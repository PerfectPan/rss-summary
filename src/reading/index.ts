export type {
  ArticleExtract,
  DocumentMaterials,
  ReadRequest,
  ReadResult,
  VideoFrame,
  VideoVisuals
} from "./lib/document.js";
export { isVideoResearchUrl, validateArticleResearchUrl, validateResearchUrl } from "./lib/url-policy.js";
export { BrowserReader, GlmReader, HttpReader, VideoReader, type GlmPage } from "./infra/ports.js";
export { readOriginal, type ReadOriginalResult } from "./infra/read-original.js";
