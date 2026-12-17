package handler

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"io/fs"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/Wei-Shaw/sub2api/internal/config"
	"github.com/Wei-Shaw/sub2api/internal/service"

	"github.com/gin-gonic/gin"
)

func TestCleanPageImageRelativePath(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want string
		ok   bool
	}{
		{name: "single filename", in: "logo.png", want: "logo.png", ok: true},
		{name: "nested path", in: "images/logo.png", want: filepath.Join("images", "logo.png"), ok: true},
		{name: "dot prefix", in: "./logo.png", want: "logo.png", ok: true},
		{name: "url escaped slash", in: "images%2Flogo.png", want: filepath.Join("images", "logo.png"), ok: true},
		{name: "parent traversal", in: "../secret.png", ok: false},
		{name: "encoded parent traversal", in: "%2e%2e/secret.png", ok: false},
		{name: "backslash traversal", in: `images\secret.png`, ok: false},
		{name: "absolute path", in: "/etc/passwd", ok: false},
		{name: "encoded absolute path", in: "%2fetc/passwd", ok: false},
		{name: "encoded nul byte", in: "logo.png%00", ok: false},
		{name: "invalid escape", in: "logo.png%zz", ok: false},
		{name: "empty path", in: "", ok: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, ok := cleanPageImageRelativePath(tt.in)
			if ok != tt.ok {
				t.Fatalf("ok = %v, want %v", ok, tt.ok)
			}
			if got != tt.want {
				t.Fatalf("path = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestResolvePageImagePath(t *testing.T) {
	root := t.TempDir()
	pagesDir := filepath.Join(root, "pages")
	base := filepath.Join(pagesDir, "guide")
	if err := os.MkdirAll(filepath.Join(base, "images"), 0755); err != nil {
		t.Fatalf("create images dir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(base, "logo.png"), []byte("fake"), 0644); err != nil {
		t.Fatalf("create direct image: %v", err)
	}
	if err := os.WriteFile(filepath.Join(base, "images", "logo.png"), []byte("fake"), 0644); err != nil {
		t.Fatalf("create image: %v", err)
	}

	got, ok := resolvePageImagePath(pagesDir, base, "logo.png")
	if !ok {
		t.Fatal("expected direct image path to be accepted")
	}
	want := mustEvalSymlinks(t, filepath.Join(base, "logo.png"))
	if got != want {
		t.Fatalf("path = %q, want %q", got, want)
	}

	got, ok = resolvePageImagePath(pagesDir, base, "images/logo.png")
	if !ok {
		t.Fatal("expected nested image path to be accepted")
	}
	want = mustEvalSymlinks(t, filepath.Join(base, "images", "logo.png"))
	if got != want {
		t.Fatalf("path = %q, want %q", got, want)
	}

	if got, ok := resolvePageImagePath(pagesDir, base, "../guide.md"); ok {
		t.Fatalf("expected traversal to be rejected, got %q", got)
	}
}

func TestResolvePageImagePathRejectsSymlinkEscape(t *testing.T) {
	root := t.TempDir()
	pagesDir := filepath.Join(root, "pages")
	base := filepath.Join(pagesDir, "guide")
	outside := filepath.Join(root, "outside")

	if err := os.MkdirAll(base, 0755); err != nil {
		t.Fatalf("create page dir: %v", err)
	}
	if err := os.MkdirAll(outside, 0755); err != nil {
		t.Fatalf("create outside dir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(outside, "secret.png"), []byte("secret"), 0644); err != nil {
		t.Fatalf("create outside file: %v", err)
	}
	if err := os.Symlink(outside, filepath.Join(base, "images")); err != nil {
		t.Skipf("symlink not supported: %v", err)
	}

	if got, ok := resolvePageImagePath(pagesDir, base, "images/secret.png"); ok {
		t.Fatalf("expected symlink escape to be rejected, got %q", got)
	}
}

func mustEvalSymlinks(t *testing.T, path string) string {
	t.Helper()

	realPath, err := filepath.EvalSymlinks(path)
	if err != nil {
		t.Fatalf("eval symlinks for %q: %v", path, err)
	}
	return realPath
}

// pageTestSettingRepo only implements GetValue, the sole method the page handlers use.
type pageTestSettingRepo struct {
	service.SettingRepository
	menuItems string
}

func (r pageTestSettingRepo) GetValue(context.Context, string) (string, error) {
	if r.menuItems == "" {
		return "", errors.New("setting not configured")
	}
	return r.menuItems, nil
}

func pageTestPass(c *gin.Context) { c.Next() }

func newPageTestRouter(t *testing.T, dataDir string, menuItems string) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)

	r := gin.New()
	RegisterPageRoutes(
		r.Group("/api/v1"),
		dataDir,
		pageTestPass, pageTestPass, pageTestPass, pageTestPass,
		service.NewSettingService(pageTestSettingRepo{menuItems: menuItems}, &config.Config{}),
	)
	return r
}

func doPageRequest(t *testing.T, r http.Handler, method, path string, body []byte, contentType string, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()

	req := httptest.NewRequest(method, path, bytes.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}

	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

type pageTestPayload struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    struct {
		Slug      string `json:"slug"`
		ContentMD string `json:"content_md"`
		UpdatedAt string `json:"updated_at"`
		Version   string `json:"version"`
		Filename  string `json:"filename"`
	} `json:"data"`
}

func decodePagePayload(t *testing.T, w *httptest.ResponseRecorder) pageTestPayload {
	t.Helper()

	var p pageTestPayload
	if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil {
		t.Fatalf("decode response %q: %v", w.Body.String(), err)
	}
	return p
}

func sha256Hex(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

func pagePutBody(t *testing.T, content string) []byte {
	t.Helper()

	body, err := json.Marshal(map[string]string{"content_md": content})
	if err != nil {
		t.Fatalf("marshal body: %v", err)
	}
	return body
}

func writeFile(t *testing.T, path string, content []byte) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatalf("create dir for %s: %v", path, err)
	}
	if err := os.WriteFile(path, content, 0644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

func listFiles(t *testing.T, root string) string {
	t.Helper()

	var files []string
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.IsDir() {
			files = append(files, path)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walk %s: %v", root, err)
	}
	return strings.Join(files, "\n")
}

func pageTestImage(t *testing.T, format string) []byte {
	t.Helper()

	var buf bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	var err error
	switch format {
	case "png":
		err = png.Encode(&buf, img)
	case "jpg":
		err = jpeg.Encode(&buf, img, nil)
	}
	if err != nil {
		t.Fatalf("encode %s: %v", format, err)
	}
	return buf.Bytes()
}

func pageTestMultipart(t *testing.T, field, filename string, content []byte) (*bytes.Buffer, string) {
	t.Helper()

	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	part, err := w.CreateFormFile(field, filename)
	if err != nil {
		t.Fatalf("create form file: %v", err)
	}
	if _, err := part.Write(content); err != nil {
		t.Fatalf("write form file: %v", err)
	}
	if err := w.Close(); err != nil {
		t.Fatalf("close multipart writer: %v", err)
	}
	return &buf, w.FormDataContentType()
}

func TestGetPageContentVisibility(t *testing.T) {
	if BuiltinTutorialSlug != "tutorial" {
		t.Fatalf("BuiltinTutorialSlug = %q, want tutorial", BuiltinTutorialSlug)
	}

	tests := []struct {
		name       string
		menuItems  string
		slug       string
		wantStatus int
	}{
		{name: "builtin slug without menu item", slug: BuiltinTutorialSlug, wantStatus: http.StatusOK},
		{name: "other slug without menu item", slug: "about", wantStatus: http.StatusNotFound},
		{name: "other slug listed in menu items", menuItems: `[{"title":"About","url":"md:about"}]`, slug: "about", wantStatus: http.StatusOK},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dataDir := t.TempDir()
			writeFile(t, filepath.Join(dataDir, "pages", "about.md"), []byte("# About"))
			r := newPageTestRouter(t, dataDir, tt.menuItems)

			w := doPageRequest(t, r, http.MethodGet, "/api/v1/pages/"+tt.slug, nil, "", nil)

			if w.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d; body = %q", w.Code, tt.wantStatus, w.Body.String())
			}
			if tt.wantStatus != http.StatusOK {
				return
			}
			disk, err := os.ReadFile(filepath.Join(dataDir, "pages", tt.slug+".md"))
			if err != nil {
				t.Fatalf("read page: %v", err)
			}
			if w.Body.String() != string(disk) {
				t.Fatalf("body = %q, want %q", w.Body.String(), disk)
			}
		})
	}
}

func TestServePageImageVisibility(t *testing.T) {
	tests := []struct {
		name       string
		menuItems  string
		slug       string
		wantStatus int
	}{
		{name: "builtin slug without menu item", slug: BuiltinTutorialSlug, wantStatus: http.StatusOK},
		{name: "other slug without menu item", slug: "about", wantStatus: http.StatusNotFound},
		{name: "other slug listed in menu items", menuItems: `[{"title":"About","url":"md:about"}]`, slug: "about", wantStatus: http.StatusOK},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dataDir := t.TempDir()
			writeFile(t, filepath.Join(dataDir, "pages", tt.slug, "logo.png"), []byte("fake-png"))
			r := newPageTestRouter(t, dataDir, tt.menuItems)

			w := doPageRequest(t, r, http.MethodGet, "/api/v1/pages/"+tt.slug+"/images/logo.png", nil, "", nil)

			if w.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d", w.Code, tt.wantStatus)
			}
			if tt.wantStatus == http.StatusOK && w.Body.String() != "fake-png" {
				t.Fatalf("body = %q, want %q", w.Body.String(), "fake-png")
			}
		})
	}
}

func TestGetPageContentETag(t *testing.T) {
	const content = "# Tutorial\n\nhello\n"
	dataDir := t.TempDir()
	writeFile(t, filepath.Join(dataDir, "pages", "tutorial.md"), []byte(content))
	r := newPageTestRouter(t, dataDir, "")

	etag := `"` + sha256Hex(content) + `"`
	tests := []struct {
		name        string
		ifNoneMatch string
		wantStatus  int
	}{
		{name: "no If-None-Match", wantStatus: http.StatusOK},
		{name: "matching ETag", ifNoneMatch: etag, wantStatus: http.StatusNotModified},
		{name: "weak ETag", ifNoneMatch: `W/` + etag, wantStatus: http.StatusNotModified},
		{name: "ETag in list", ifNoneMatch: `"stale", ` + etag, wantStatus: http.StatusNotModified},
		{name: "wildcard", ifNoneMatch: "*", wantStatus: http.StatusNotModified},
		{name: "stale ETag", ifNoneMatch: `"stale"`, wantStatus: http.StatusOK},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			headers := map[string]string{}
			if tt.ifNoneMatch != "" {
				headers["If-None-Match"] = tt.ifNoneMatch
			}

			w := doPageRequest(t, r, http.MethodGet, "/api/v1/pages/tutorial", nil, "", headers)

			if w.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d", w.Code, tt.wantStatus)
			}
			if got := w.Header().Get("ETag"); got != etag {
				t.Fatalf("ETag = %q, want %q", got, etag)
			}
			if got := w.Header().Get("Cache-Control"); got != "private, no-cache" {
				t.Fatalf("Cache-Control = %q", got)
			}
			switch tt.wantStatus {
			case http.StatusNotModified:
				if w.Body.Len() != 0 {
					t.Fatalf("304 body = %q, want empty", w.Body.String())
				}
			case http.StatusOK:
				if w.Body.String() != content {
					t.Fatalf("body = %q, want %q", w.Body.String(), content)
				}
			}
		})
	}

	// Error responses keep their bodies and gain no validators.
	w := doPageRequest(t, r, http.MethodGet, "/api/v1/pages/about", nil, "", map[string]string{"If-None-Match": "*"})
	if w.Code != http.StatusNotFound {
		t.Fatalf("missing page status = %d, want %d", w.Code, http.StatusNotFound)
	}
	if !strings.Contains(w.Body.String(), "page not found") {
		t.Fatalf("missing page body = %q", w.Body.String())
	}
	if got := w.Header().Get("ETag"); got != "" {
		t.Fatalf("error response ETag = %q, want none", got)
	}
}

func TestAdminPageRoundTrip(t *testing.T) {
	const content = "# Guide\n\nHello \"world\"\n"
	dataDir := t.TempDir()
	r := newPageTestRouter(t, dataDir, "")

	w := doPageRequest(t, r, http.MethodPut, "/api/v1/admin/pages/guide", pagePutBody(t, content), "application/json", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("PUT status = %d, body = %s", w.Code, w.Body.String())
	}
	got := decodePagePayload(t, w).Data
	if got.Slug != "guide" || got.ContentMD != content {
		t.Fatalf("PUT payload = %+v", got)
	}
	if got.Version != sha256Hex(content) {
		t.Fatalf("PUT version = %q, want %q", got.Version, sha256Hex(content))
	}
	updatedAt, err := time.Parse(time.RFC3339, got.UpdatedAt)
	if err != nil {
		t.Fatalf("PUT updated_at = %q not RFC3339: %v", got.UpdatedAt, err)
	}
	if updatedAt.IsZero() {
		t.Fatal("PUT updated_at is zero")
	}

	disk, err := os.ReadFile(filepath.Join(dataDir, "pages", "guide.md"))
	if err != nil {
		t.Fatalf("read saved page: %v", err)
	}
	if string(disk) != content {
		t.Fatalf("saved page = %q, want %q", disk, content)
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(filepath.Join(dataDir, "pages", "guide.md"))
		if err != nil {
			t.Fatalf("stat saved page: %v", err)
		}
		if perm := info.Mode().Perm(); perm != 0644 {
			t.Fatalf("saved page mode = %o, want 644", perm)
		}
	}

	w = doPageRequest(t, r, http.MethodGet, "/api/v1/admin/pages/guide", nil, "", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("GET status = %d, body = %s", w.Code, w.Body.String())
	}
	if want := decodePagePayload(t, w).Data; want != got {
		t.Fatalf("GET payload = %+v, want %+v", want, got)
	}

	w = doPageRequest(t, r, http.MethodGet, "/api/v1/admin/pages/missing", nil, "", nil)
	if w.Code != http.StatusNotFound {
		t.Fatalf("GET missing status = %d, want %d", w.Code, http.StatusNotFound)
	}

	if strings.Contains(listFiles(t, dataDir), ".tmp-") {
		t.Fatalf("temp file left behind:\n%s", listFiles(t, dataDir))
	}
}

func TestAdminUpdatePageCreatesMissingPagesDir(t *testing.T) {
	dataDir := t.TempDir()
	r := newPageTestRouter(t, dataDir, "")
	if err := os.RemoveAll(filepath.Join(dataDir, "pages")); err != nil {
		t.Fatalf("remove pages dir: %v", err)
	}

	w := doPageRequest(t, r, http.MethodPut, "/api/v1/admin/pages/guide", pagePutBody(t, "hello"), "application/json", nil)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", w.Code, w.Body.String())
	}
	disk, err := os.ReadFile(filepath.Join(dataDir, "pages", "guide.md"))
	if err != nil {
		t.Fatalf("read saved page: %v", err)
	}
	if string(disk) != "hello" {
		t.Fatalf("saved page = %q", disk)
	}
}

func TestAdminUpdatePageValidation(t *testing.T) {
	tests := []struct {
		name       string
		slug       string
		body       []byte
		wantStatus int
	}{
		{name: "parent directory slug", slug: "..", body: pagePutBody(t, "x"), wantStatus: http.StatusBadRequest},
		{name: "slug with dot", slug: "a.b", body: pagePutBody(t, "x"), wantStatus: http.StatusBadRequest},
		{name: "leading hyphen slug", slug: "-guide", body: pagePutBody(t, "x"), wantStatus: http.StatusBadRequest},
		{name: "slug too long", slug: strings.Repeat("a", 65), body: pagePutBody(t, "x"), wantStatus: http.StatusBadRequest},
		{name: "malformed JSON", slug: "guide", body: []byte(`{"content_md":`), wantStatus: http.StatusBadRequest},
		{name: "wrong field type", slug: "guide", body: []byte(`{"content_md": 1}`), wantStatus: http.StatusBadRequest},
		{name: "oversize content", slug: "guide", body: pagePutBody(t, strings.Repeat("a", maxPageFileSize+1)), wantStatus: http.StatusRequestEntityTooLarge},
		{name: "content at max size", slug: "guide", body: pagePutBody(t, strings.Repeat("a", maxPageFileSize)), wantStatus: http.StatusOK},
		{name: "empty content", slug: "guide", body: pagePutBody(t, ""), wantStatus: http.StatusOK},
		{name: "slug at max length", slug: strings.Repeat("a", 64), body: pagePutBody(t, "x"), wantStatus: http.StatusOK},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dataDir := t.TempDir()
			r := newPageTestRouter(t, dataDir, "")
			before := listFiles(t, dataDir)

			w := doPageRequest(t, r, http.MethodPut, "/api/v1/admin/pages/"+tt.slug, tt.body, "application/json", nil)

			if w.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d; body = %s", w.Code, tt.wantStatus, w.Body.String())
			}
			if tt.wantStatus != http.StatusOK {
				if after := listFiles(t, dataDir); after != before {
					t.Fatalf("rejected request changed files:\n%s", after)
				}
				return
			}
			disk, err := os.ReadFile(filepath.Join(dataDir, "pages", tt.slug+".md"))
			if err != nil {
				t.Fatalf("read saved page: %v", err)
			}
			if got := decodePagePayload(t, w).Data; got.Version != sha256Hex(string(disk)) {
				t.Fatalf("version = %q, want %q", got.Version, sha256Hex(string(disk)))
			}
		})
	}
}

func TestAdminPageHandlersRejectTraversalSlug(t *testing.T) {
	dataDir := t.TempDir()
	h := NewPageHandler(dataDir, nil)

	handlers := map[string]gin.HandlerFunc{
		"get":    h.AdminGetPage,
		"update": h.AdminUpdatePage,
		"upload": h.AdminUploadPageImage,
	}
	for name, handlerFunc := range handlers {
		t.Run(name, func(t *testing.T) {
			before := listFiles(t, dataDir)
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)
			c.Request = httptest.NewRequest(http.MethodPut, "/", bytes.NewReader(pagePutBody(t, "x")))
			c.Params = gin.Params{{Key: "slug", Value: "../escape"}}

			handlerFunc(c)

			if w.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want %d; body = %s", w.Code, http.StatusBadRequest, w.Body.String())
			}
			if after := listFiles(t, dataDir); after != before {
				t.Fatalf("request with traversal slug changed files:\n%s", after)
			}
		})
	}
}

func TestAdminUploadPageImage(t *testing.T) {
	paddedPNG := func(size int) []byte {
		content := make([]byte, size)
		copy(content, pageTestImage(t, "png"))
		return content
	}

	tests := []struct {
		name         string
		field        string
		slug         string
		clientName   string
		content      []byte
		wantStatus   int
		wantFilename string
	}{
		{name: "png accepted", field: "file", slug: "guide", clientName: "photo.dat", content: pageTestImage(t, "png"), wantStatus: http.StatusOK, wantFilename: `^[0-9a-f]{16}\.png$`},
		{name: "jpeg named png", field: "file", slug: "guide", clientName: "photo.png", content: pageTestImage(t, "jpg"), wantStatus: http.StatusOK, wantFilename: `^[0-9a-f]{16}\.jpg$`},
		{name: "text rejected", field: "file", slug: "guide", clientName: "notes.txt", content: []byte("just text"), wantStatus: http.StatusBadRequest},
		{name: "html named png rejected", field: "file", slug: "guide", clientName: "photo.png", content: []byte("<html><body>x</body></html>"), wantStatus: http.StatusBadRequest},
		{name: "svg named png rejected", field: "file", slug: "guide", clientName: "photo.png", content: []byte(`<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>`), wantStatus: http.StatusBadRequest},
		{name: "empty file rejected", field: "file", slug: "guide", clientName: "empty.png", wantStatus: http.StatusBadRequest},
		{name: "missing file field", field: "upload", slug: "guide", clientName: "photo.png", content: pageTestImage(t, "png"), wantStatus: http.StatusBadRequest},
		{name: "file over limit", field: "file", slug: "guide", clientName: "big.png", content: paddedPNG(maxPageImageSize + 1), wantStatus: http.StatusRequestEntityTooLarge},
		{name: "body far over limit", field: "file", slug: "guide", clientName: "big.png", content: paddedPNG(maxPageImageSize + (200 << 10)), wantStatus: http.StatusRequestEntityTooLarge},
		{name: "parent directory slug", field: "file", slug: "..", clientName: "photo.png", content: pageTestImage(t, "png"), wantStatus: http.StatusBadRequest},
		{name: "slug with dot", field: "file", slug: "a.b", clientName: "photo.png", content: pageTestImage(t, "png"), wantStatus: http.StatusBadRequest},
		{name: "backslash traversal slug", field: "file", slug: `..\escape`, clientName: "photo.png", content: pageTestImage(t, "png"), wantStatus: http.StatusBadRequest},
		{name: "slug too long", field: "file", slug: strings.Repeat("a", 65), clientName: "photo.png", content: pageTestImage(t, "png"), wantStatus: http.StatusBadRequest},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dataDir := t.TempDir()
			r := newPageTestRouter(t, dataDir, "")
			before := listFiles(t, dataDir)

			body, contentType := pageTestMultipart(t, tt.field, tt.clientName, tt.content)
			path := "/api/v1/admin/pages/" + url.PathEscape(tt.slug) + "/images"
			w := doPageRequest(t, r, http.MethodPost, path, body.Bytes(), contentType, nil)

			if w.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d; body = %s", w.Code, tt.wantStatus, w.Body.String())
			}
			if tt.wantStatus != http.StatusOK {
				if after := listFiles(t, dataDir); after != before {
					t.Fatalf("rejected upload changed files:\n%s", after)
				}
				return
			}

			filename := decodePagePayload(t, w).Data.Filename
			if !regexp.MustCompile(tt.wantFilename).MatchString(filename) {
				t.Fatalf("filename = %q, want pattern %q", filename, tt.wantFilename)
			}
			storedPath := filepath.Join(dataDir, "pages", tt.slug, filename)
			stored, err := os.ReadFile(storedPath)
			if err != nil {
				t.Fatalf("read stored image: %v", err)
			}
			if !bytes.Equal(stored, tt.content) {
				t.Fatalf("stored image = %d bytes, upload = %d bytes", len(stored), len(tt.content))
			}
			var others []string
			for _, f := range strings.Split(listFiles(t, dataDir), "\n") {
				if f != storedPath {
					others = append(others, f)
				}
			}
			if got := strings.Join(others, "\n"); got != before {
				t.Fatalf("unexpected files:\n%s", got)
			}
		})
	}
}

func TestRegisterPageRoutesMiddlewareChains(t *testing.T) {
	gin.SetMode(gin.TestMode)
	dataDir := t.TempDir()

	var order []string
	record := func(name string) gin.HandlerFunc {
		return func(c *gin.Context) {
			order = append(order, name)
			c.Next()
		}
	}
	r := gin.New()
	RegisterPageRoutes(r.Group("/api/v1"), dataDir, record("jwtAuth"), record("adminAuth"), record("adminRateLimit"), record("auditLog"), nil)

	tests := []struct {
		name      string
		method    string
		path      string
		wantOrder string
	}{
		{name: "content", method: http.MethodGet, path: "/api/v1/pages/tutorial", wantOrder: "jwtAuth"},
		{name: "image", method: http.MethodGet, path: "/api/v1/pages/tutorial/images/logo.png"},
		{name: "list", method: http.MethodGet, path: "/api/v1/pages", wantOrder: "adminAuth"},
		{name: "admin get", method: http.MethodGet, path: "/api/v1/admin/pages/tutorial", wantOrder: "adminAuth,adminRateLimit,auditLog"},
		{name: "admin put", method: http.MethodPut, path: "/api/v1/admin/pages/tutorial", wantOrder: "adminAuth,adminRateLimit,auditLog"},
		{name: "admin upload", method: http.MethodPost, path: "/api/v1/admin/pages/tutorial/images", wantOrder: "adminAuth,adminRateLimit,auditLog"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			order = nil

			doPageRequest(t, r, tt.method, tt.path, nil, "", nil)

			if got := strings.Join(order, ","); got != tt.wantOrder {
				t.Fatalf("middleware order = %q, want %q", got, tt.wantOrder)
			}
		})
	}
}

func TestRegisterPageRoutesAdminAuthGuardsEditing(t *testing.T) {
	gin.SetMode(gin.TestMode)
	dataDir := t.TempDir()
	reached := false

	r := gin.New()
	RegisterPageRoutes(
		r.Group("/api/v1"),
		dataDir,
		pageTestPass,
		func(c *gin.Context) { c.AbortWithStatus(http.StatusUnauthorized) },
		func(c *gin.Context) { reached = true; c.Next() },
		pageTestPass,
		nil,
	)

	w := doPageRequest(t, r, http.MethodPut, "/api/v1/admin/pages/guide", pagePutBody(t, "x"), "application/json", nil)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want %d", w.Code, http.StatusUnauthorized)
	}
	if reached {
		t.Fatal("rate limiter ran after adminAuth aborted")
	}
	if _, err := os.Stat(filepath.Join(dataDir, "pages", "guide.md")); !os.IsNotExist(err) {
		t.Fatalf("page written without admin auth: %v", err)
	}
}
