package pageseed

import (
	"bytes"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"testing"
	"testing/fstest"
)

func TestInstallCopiesEmbeddedSeedWhenMissing(t *testing.T) {
	pagesDir := filepath.Join(t.TempDir(), "pages")

	if err := Install(pagesDir); err != nil {
		t.Fatalf("Install: %v", err)
	}

	seeded := 0
	err := fs.WalkDir(seedFS, ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		want, err := fs.ReadFile(seedFS, path)
		if err != nil {
			return err
		}
		got, err := os.ReadFile(filepath.Join(pagesDir, filepath.FromSlash(path)))
		if err != nil {
			return err
		}
		if !bytes.Equal(got, want) {
			t.Errorf("%s seeded as %d bytes, want the %d embedded bytes", path, len(got), len(want))
		}
		seeded++
		return nil
	})
	if err != nil {
		t.Fatalf("verify seeded files: %v", err)
	}
	if seeded < 2 {
		t.Fatalf("expected the tutorial and its images in the seed, got %d files", seeded)
	}
}

func TestSeedImagesAreAllReferencedByTheTutorial(t *testing.T) {
	md, err := fs.ReadFile(seedFS, SeedSlug+".md")
	if err != nil {
		t.Fatalf("read embedded tutorial: %v", err)
	}
	entries, err := fs.ReadDir(seedFS, SeedSlug)
	if err != nil {
		t.Fatalf("read embedded images: %v", err)
	}

	embedded := map[string]bool{}
	for _, e := range entries {
		embedded[e.Name()] = true
	}
	ref := regexp.MustCompile(`!\[[^\]]*\]\(([^)]+)\)`)
	for _, m := range ref.FindAllStringSubmatch(string(md), -1) {
		if !embedded[m[1]] {
			t.Errorf("tutorial references %s, which is not embedded", m[1])
		}
		embedded[m[1]] = false
	}
	for name, unreferenced := range embedded {
		if unreferenced {
			t.Errorf("%s is embedded but never referenced by the tutorial", name)
		}
	}
}

func TestInstallDoesNotOverwriteExistingTutorial(t *testing.T) {
	pagesDir := filepath.Join(t.TempDir(), "pages")
	if err := os.MkdirAll(pagesDir, 0755); err != nil {
		t.Fatalf("create pages dir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(pagesDir, "tutorial.md"), []byte("# Edited by admin"), 0644); err != nil {
		t.Fatalf("write existing tutorial: %v", err)
	}

	if err := Install(pagesDir); err != nil {
		t.Fatalf("Install: %v", err)
	}

	content, err := os.ReadFile(filepath.Join(pagesDir, "tutorial.md"))
	if err != nil {
		t.Fatalf("read tutorial: %v", err)
	}
	if string(content) != "# Edited by admin" {
		t.Fatalf("tutorial overwritten: %q", content)
	}
}

func TestInstallCopiesImagesWithoutOverwriting(t *testing.T) {
	pagesDir := filepath.Join(t.TempDir(), "pages")
	existing := filepath.Join(pagesDir, "tutorial", "shots", "old.png")
	if err := os.MkdirAll(filepath.Dir(existing), 0755); err != nil {
		t.Fatalf("create image dir: %v", err)
	}
	if err := os.WriteFile(existing, []byte("mine"), 0644); err != nil {
		t.Fatalf("write existing image: %v", err)
	}

	seed := fstest.MapFS{
		"tutorial.md":            {Data: []byte("# seed")},
		"tutorial/logo.png":      {Data: []byte("seed-logo")},
		"tutorial/shots/old.png": {Data: []byte("seed-old")},
		"tutorial/shots/new.png": {Data: []byte("seed-new")},
	}
	if err := install(pagesDir, seed); err != nil {
		t.Fatalf("install: %v", err)
	}

	tests := []struct {
		path string
		want string
	}{
		{path: "tutorial.md", want: "# seed"},
		{path: "tutorial/logo.png", want: "seed-logo"},
		{path: "tutorial/shots/old.png", want: "mine"},
		{path: "tutorial/shots/new.png", want: "seed-new"},
	}
	for _, tt := range tests {
		content, err := os.ReadFile(filepath.Join(pagesDir, filepath.FromSlash(tt.path)))
		if err != nil {
			t.Fatalf("read %s: %v", tt.path, err)
		}
		if string(content) != tt.want {
			t.Fatalf("%s = %q, want %q", tt.path, content, tt.want)
		}
	}
}
