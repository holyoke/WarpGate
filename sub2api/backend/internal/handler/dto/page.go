package dto

import "time"

type Page struct {
	Slug      string    `json:"slug"`
	ContentMD string    `json:"content_md"`
	UpdatedAt time.Time `json:"updated_at"`
	Version   string    `json:"version"`
}

type PageImageUpload struct {
	Filename string `json:"filename"`
}
