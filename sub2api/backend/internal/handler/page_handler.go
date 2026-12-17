package handler

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/Wei-Shaw/sub2api/internal/handler/dto"
	"github.com/Wei-Shaw/sub2api/internal/handler/pageseed"
	"github.com/Wei-Shaw/sub2api/internal/pkg/logger"
	"github.com/Wei-Shaw/sub2api/internal/pkg/response"
	middleware2 "github.com/Wei-Shaw/sub2api/internal/server/middleware"
	"github.com/Wei-Shaw/sub2api/internal/service"
	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
)

var validSlugPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]*$`)

// BuiltinTutorialSlug is served without a custom_menu_items entry.
const BuiltinTutorialSlug = pageseed.SeedSlug

const maxPageFileSize = 1 << 20 // 1MB

const maxPageImageSize = 5 << 20 // 5MB

// JSON escaping inflates content_md beyond its raw size.
const maxPageRequestSize = maxPageFileSize * 4

type PageHandler struct {
	pagesDir       string
	settingService *service.SettingService
}

func NewPageHandler(dataDir string, settingService *service.SettingService) *PageHandler {
	pagesDir := filepath.Join(dataDir, "pages")
	_ = os.MkdirAll(pagesDir, 0755)
	if err := pageseed.Install(pagesDir); err != nil {
		logger.L().Warn("page.seed_install_failed",
			zap.String("pages_dir", pagesDir),
			zap.Error(err),
		)
	}
	return &PageHandler{pagesDir: pagesDir, settingService: settingService}
}

// GetPageContent serves raw markdown content for a given slug.
// GET /api/v1/pages/:slug
func (h *PageHandler) GetPageContent(c *gin.Context) {
	slug := c.Param("slug")
	if !validSlugPattern.MatchString(slug) || len(slug) > 64 {
		response.BadRequest(c, "Invalid page slug")
		return
	}

	// Visibility check: slug must be configured in custom_menu_items
	// and the user must have permission based on visibility setting.
	// Built-in pages bypass this check.
	if !isBuiltinPageSlug(slug) && !h.checkSlugVisibility(c, slug) {
		c.JSON(http.StatusNotFound, gin.H{"error": "page not found"})
		return
	}

	filePath := filepath.Join(h.pagesDir, slug+".md")
	cleaned := filepath.Clean(filePath)
	if !strings.HasPrefix(cleaned, filepath.Clean(h.pagesDir)) {
		response.BadRequest(c, "Invalid page slug")
		return
	}

	info, err := os.Stat(cleaned)
	if err != nil || info.IsDir() {
		c.JSON(http.StatusNotFound, gin.H{"error": "page not found"})
		return
	}
	if info.Size() > maxPageFileSize {
		c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": "page too large"})
		return
	}

	content, err := os.ReadFile(cleaned)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to read page"})
		return
	}

	etag := "\"" + pageVersion(content) + "\""
	c.Header("ETag", etag)
	c.Header("Cache-Control", "private, no-cache")
	if etagMatches(c.GetHeader("If-None-Match"), etag) {
		c.Status(http.StatusNotModified)
		return
	}

	c.Data(http.StatusOK, "text/markdown; charset=utf-8", content)
}

// ListPages returns available page slugs.
// GET /api/v1/pages
func (h *PageHandler) ListPages(c *gin.Context) {
	entries, err := os.ReadDir(h.pagesDir)
	if err != nil {
		response.Success(c, []string{})
		return
	}

	slugs := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		if strings.HasSuffix(name, ".md") {
			slugs = append(slugs, strings.TrimSuffix(name, ".md"))
		}
	}
	response.Success(c, slugs)
}

// ServePageImage serves images from data/pages/{slug}/ directory.
// GET /api/v1/pages/:slug/images/*filename
// No JWT required (browser img tags can't carry tokens), but visibility is checked.
func (h *PageHandler) ServePageImage(c *gin.Context) {
	slug := c.Param("slug")
	filename := c.Param("filename")
	filename = strings.TrimPrefix(filename, "/")

	if !validSlugPattern.MatchString(slug) || len(slug) > 64 {
		c.Status(http.StatusNotFound)
		return
	}

	if !isBuiltinPageSlug(slug) && !h.checkImageSlugVisibility(c, slug) {
		c.Status(http.StatusNotFound)
		return
	}

	imagesDir := filepath.Join(h.pagesDir, slug)
	cleaned, ok := resolvePageImagePath(h.pagesDir, imagesDir, filename)
	if !ok {
		c.Status(http.StatusNotFound)
		return
	}

	info, err := os.Stat(cleaned)
	if err != nil || info.IsDir() {
		c.Status(http.StatusNotFound)
		return
	}

	c.File(cleaned)
}

// AdminGetPage returns a page for editing.
// GET /api/v1/admin/pages/:slug
func (h *PageHandler) AdminGetPage(c *gin.Context) {
	slug := c.Param("slug")
	if !isValidPageSlug(slug) {
		response.BadRequest(c, "Invalid page slug")
		return
	}

	content, info, err := readPageFile(h.pagesDir, slug)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			response.NotFound(c, "page not found")
			return
		}
		response.InternalError(c, "failed to read page")
		return
	}

	response.Success(c, newPageDTO(slug, content, info))
}

type updatePageRequest struct {
	ContentMD string `json:"content_md"`
}

// AdminUpdatePage creates or replaces a page's markdown.
// PUT /api/v1/admin/pages/:slug
func (h *PageHandler) AdminUpdatePage(c *gin.Context) {
	slug := c.Param("slug")
	if !isValidPageSlug(slug) {
		response.BadRequest(c, "Invalid page slug")
		return
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxPageRequestSize)
	var req updatePageRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		if isBodyTooLarge(err) {
			response.Error(c, http.StatusRequestEntityTooLarge, "Page content too large")
		} else {
			response.BadRequest(c, "Invalid request body")
		}
		return
	}
	if len(req.ContentMD) > maxPageFileSize {
		response.Error(c, http.StatusRequestEntityTooLarge, "Page content too large")
		return
	}

	content := []byte(req.ContentMD)
	info, err := writePageFile(h.pagesDir, slug, content)
	if err != nil {
		response.InternalError(c, "failed to save page")
		return
	}

	response.Success(c, newPageDTO(slug, content, info))
}

// AdminUploadPageImage stores an image next to a page and returns its generated filename.
// POST /api/v1/admin/pages/:slug/images
func (h *PageHandler) AdminUploadPageImage(c *gin.Context) {
	slug := c.Param("slug")
	if !isValidPageSlug(slug) {
		response.BadRequest(c, "Invalid page slug")
		return
	}

	data, err := readPageImageUpload(c)
	if err != nil {
		if errors.Is(err, errPageImageTooLarge) {
			response.Error(c, http.StatusRequestEntityTooLarge, "Image too large")
		} else {
			response.BadRequest(c, "Invalid image upload")
		}
		return
	}

	ext := pageImageExts[strings.TrimSpace(strings.Split(http.DetectContentType(data), ";")[0])]
	if ext == "" {
		response.BadRequest(c, "Unsupported image type")
		return
	}

	name, err := randomImageName(ext)
	if err != nil {
		response.InternalError(c, "failed to generate image name")
		return
	}
	dir := filepath.Join(h.pagesDir, slug)
	if err := os.MkdirAll(dir, 0755); err != nil {
		response.InternalError(c, "failed to store image")
		return
	}
	if err := os.WriteFile(filepath.Join(dir, name), data, 0644); err != nil {
		response.InternalError(c, "failed to store image")
		return
	}

	response.Success(c, dto.PageImageUpload{Filename: name})
}

func resolvePageImagePath(pagesDir, imagesDir, filename string) (string, bool) {
	relPath, ok := cleanPageImageRelativePath(filename)
	if !ok {
		return "", false
	}

	cleanedPagesDir := filepath.Clean(pagesDir)
	cleanedImagesDir := filepath.Clean(imagesDir)
	cleanedTarget := filepath.Clean(filepath.Join(cleanedImagesDir, relPath))
	if !isPathWithinBase(cleanedTarget, cleanedImagesDir) {
		return "", false
	}

	realPagesDir, err := filepath.EvalSymlinks(cleanedPagesDir)
	if err != nil {
		return "", false
	}
	realImagesDir, err := filepath.EvalSymlinks(cleanedImagesDir)
	if err != nil || !isPathWithinBase(realImagesDir, realPagesDir) {
		return "", false
	}
	realTarget, err := filepath.EvalSymlinks(cleanedTarget)
	if err != nil || !isPathWithinBase(realTarget, realImagesDir) {
		return "", false
	}
	return realTarget, true
}

func cleanPageImageRelativePath(filename string) (string, bool) {
	if filename == "" {
		return "", false
	}
	if strings.HasPrefix(filename, "/") {
		return "", false
	}
	decoded, err := url.PathUnescape(filename)
	if err != nil {
		return "", false
	}
	if decoded == "" || strings.HasPrefix(decoded, "/") || strings.Contains(decoded, "\\") || strings.ContainsRune(decoded, 0) {
		return "", false
	}

	parts := make([]string, 0)
	for _, part := range strings.Split(decoded, "/") {
		switch part {
		case "", ".":
			continue
		case "..":
			return "", false
		default:
			parts = append(parts, part)
		}
	}
	if len(parts) == 0 {
		return "", false
	}

	relPath := filepath.Join(parts...)
	if filepath.IsAbs(relPath) || filepath.VolumeName(relPath) != "" {
		return "", false
	}
	return relPath, true
}

func isPathWithinBase(path, base string) bool {
	rel, err := filepath.Rel(filepath.Clean(base), filepath.Clean(path))
	if err != nil {
		return false
	}
	return rel != "." && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// findSlugVisibility looks up the slug in custom_menu_items and returns (visibility, found).
func (h *PageHandler) findSlugVisibility(c *gin.Context, slug string) (string, bool) {
	if h.settingService == nil {
		return "", false
	}

	raw := h.settingService.GetCustomMenuItemsRaw(c.Request.Context())
	if raw == "" || raw == "[]" {
		return "", false
	}

	var items []struct {
		URL        string `json:"url"`
		PageSlug   string `json:"page_slug"`
		Visibility string `json:"visibility"`
	}
	if err := json.Unmarshal([]byte(raw), &items); err != nil {
		return "", false
	}

	for _, item := range items {
		itemSlug := item.PageSlug
		if itemSlug == "" && strings.HasPrefix(item.URL, "md:") {
			itemSlug = strings.TrimPrefix(item.URL, "md:")
		}
		if itemSlug == slug {
			return item.Visibility, true
		}
	}
	return "", false
}

// checkSlugVisibility verifies the slug is configured in custom_menu_items
// and the authenticated user has permission to view it.
func (h *PageHandler) checkSlugVisibility(c *gin.Context, slug string) bool {
	visibility, found := h.findSlugVisibility(c, slug)
	if !found {
		return false
	}
	if visibility == "admin" {
		role, _ := middleware2.GetUserRoleFromContext(c)
		return role == "admin"
	}
	return true
}

// checkImageSlugVisibility checks visibility for image requests (no JWT available).
// Only allows user-visible pages; admin-only pages are blocked.
func (h *PageHandler) checkImageSlugVisibility(c *gin.Context, slug string) bool {
	visibility, found := h.findSlugVisibility(c, slug)
	if !found {
		return false
	}
	return visibility != "admin"
}

func isBuiltinPageSlug(slug string) bool {
	return slug == BuiltinTutorialSlug
}

func isValidPageSlug(slug string) bool {
	return validSlugPattern.MatchString(slug) && len(slug) <= 64
}

func newPageDTO(slug string, content []byte, info os.FileInfo) dto.Page {
	return dto.Page{
		Slug:      slug,
		ContentMD: string(content),
		UpdatedAt: info.ModTime().UTC(),
		Version:   pageVersion(content),
	}
}

func pageVersion(content []byte) string {
	sum := sha256.Sum256(content)
	return hex.EncodeToString(sum[:])
}

// If-None-Match uses weak comparison, so W/"..." matches a strong ETag.
func etagMatches(ifNoneMatch, etag string) bool {
	for _, token := range strings.Split(ifNoneMatch, ",") {
		candidate := strings.TrimSpace(token)
		if candidate == "*" || strings.TrimPrefix(candidate, "W/") == etag {
			return true
		}
	}
	return false
}

func readPageFile(pagesDir, slug string) ([]byte, os.FileInfo, error) {
	path := filepath.Join(pagesDir, slug+".md")
	info, err := os.Stat(path)
	if err != nil {
		return nil, nil, err
	}
	if info.IsDir() {
		return nil, nil, fmt.Errorf("%w: %s is a directory", os.ErrNotExist, path)
	}
	content, err := os.ReadFile(path)
	return content, info, err
}

func writePageFile(pagesDir, slug string, content []byte) (os.FileInfo, error) {
	if err := os.MkdirAll(pagesDir, 0755); err != nil {
		return nil, err
	}

	// Not ending in .md keeps ListPages from listing a half-written page.
	tmp, err := os.CreateTemp(pagesDir, slug+".tmp-*")
	if err != nil {
		return nil, err
	}
	tmpPath := tmp.Name()
	defer func() {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
	}()

	if _, err := tmp.Write(content); err != nil {
		return nil, err
	}
	if err := tmp.Sync(); err != nil {
		return nil, err
	}
	// os.CreateTemp defaults to 0600.
	if err := tmp.Chmod(0644); err != nil {
		return nil, err
	}
	if err := tmp.Close(); err != nil {
		return nil, err
	}

	target := filepath.Join(pagesDir, slug+".md")
	if err := os.Rename(tmpPath, target); err != nil {
		return nil, err
	}
	return os.Stat(target)
}

var errPageImageTooLarge = errors.New("page image too large")

var pageImageExts = map[string]string{
	"image/png":  "png",
	"image/jpeg": "jpg",
	"image/gif":  "gif",
	"image/webp": "webp",
}

func readPageImageUpload(c *gin.Context) ([]byte, error) {
	// The extra headroom covers multipart framing; the file itself is limited exactly.
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxPageImageSize+(64<<10))
	file, _, err := c.Request.FormFile("file")
	if err != nil {
		return nil, pageImageReadError(err)
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, maxPageImageSize+1))
	if err != nil {
		return nil, pageImageReadError(err)
	}
	if len(data) > maxPageImageSize {
		return nil, errPageImageTooLarge
	}
	return data, nil
}

func pageImageReadError(err error) error {
	if isBodyTooLarge(err) {
		return errPageImageTooLarge
	}
	return err
}

func isBodyTooLarge(err error) bool {
	var maxBytesErr *http.MaxBytesError
	return errors.As(err, &maxBytesErr)
}

func randomImageName(ext string) (string, error) {
	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf) + "." + ext, nil
}

// RegisterPageRoutes registers page routes on a router group.
func RegisterPageRoutes(v1 *gin.RouterGroup, dataDir string, jwtAuth, adminAuth, adminRateLimit, auditLog gin.HandlerFunc, settingService *service.SettingService) {
	h := NewPageHandler(dataDir, settingService)

	// Authenticated page content (JWT required + visibility check)
	pages := v1.Group("/pages")
	pages.Use(jwtAuth)
	{
		pages.GET("/:slug", h.GetPageContent)
	}

	// Images: no JWT (browser img tags can't carry tokens), visibility check in handler
	pageImages := v1.Group("/pages")
	{
		pageImages.GET("/:slug/images/*filename", h.ServePageImage)
	}

	// Admin-only: list all available pages
	adminPages := v1.Group("/pages")
	adminPages.Use(adminAuth)
	{
		adminPages.GET("", h.ListPages)
	}

	// Admin-only: edit pages
	adminPageEdit := v1.Group("/admin/pages")
	adminPageEdit.Use(adminAuth, adminRateLimit, auditLog)
	{
		adminPageEdit.GET("/:slug", h.AdminGetPage)
		adminPageEdit.PUT("/:slug", h.AdminUpdatePage)
		adminPageEdit.POST("/:slug/images", h.AdminUploadPageImage)
	}
}
