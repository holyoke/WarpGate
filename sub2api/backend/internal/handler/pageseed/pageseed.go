// Package pageseed installs the default content of built-in pages.
package pageseed

import (
	"embed"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
)

// SeedSlug is the slug of the page whose default content this package owns.
const SeedSlug = "tutorial"

//go:embed tutorial.md
//go:embed all:tutorial
var seedFS embed.FS

// Install copies the embedded defaults into pagesDir, never overwriting existing files.
func Install(pagesDir string) error {
	return install(pagesDir, seedFS)
}

func install(pagesDir string, seed fs.FS) error {
	if err := installFile(pagesDir, seed, SeedSlug+".md"); err != nil {
		return err
	}

	return fs.WalkDir(seed, SeedSlug, func(path string, d fs.DirEntry, err error) error {
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		return installFile(pagesDir, seed, path)
	})
}

func installFile(pagesDir string, seed fs.FS, name string) error {
	target := filepath.Join(pagesDir, filepath.FromSlash(name))
	if _, err := os.Stat(target); err == nil {
		return nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}

	data, err := fs.ReadFile(seed, name)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
		return err
	}
	return os.WriteFile(target, data, 0644)
}
