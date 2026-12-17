/**
 * Admin Markdown page API endpoints (built-in pages such as the tutorial)
 */

import { apiClient } from '../client'

export interface PageContent {
  slug: string
  content_md: string
  updated_at: string
  /** SHA-256 of the content, shared with the ETag of the public page endpoint. */
  version: string
}

export async function getContent(slug: string): Promise<PageContent> {
  const { data } = await apiClient.get<PageContent>(`/admin/pages/${encodeURIComponent(slug)}`)
  return data
}

export async function updateContent(slug: string, contentMD: string): Promise<PageContent> {
  const { data } = await apiClient.put<PageContent>(`/admin/pages/${encodeURIComponent(slug)}`, {
    content_md: contentMD
  })
  return data
}

export async function uploadImage(slug: string, file: File): Promise<{ filename: string }> {
  const form = new FormData()
  form.append('file', file)
  const { data } = await apiClient.post<{ filename: string }>(
    `/admin/pages/${encodeURIComponent(slug)}/images`,
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } }
  )
  return data
}

const pagesAPI = {
  getContent,
  updateContent,
  uploadImage
}

export default pagesAPI
