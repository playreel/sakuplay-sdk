export type ProblemCode =
  | 'package_too_large'
  | 'package_too_many_files'
  | 'package_invalid_zip'
  | 'package_invalid_path'
  | 'index_html_missing'
  | 'script_missing'
  | 'manifest_missing'
  | 'manifest_invalid'
  | 'manifest_not_portrait'
  | 'external_url'
  | 'inline_script'
  | 'inline_style'
  | 'data_url'
  | 'blob_url'
  | 'network_call'
  | 'worker'
  | 'dynamic_code'
  | 'blocked_dialog'
  | 'stale_sdk'
  | 'large_blocking_scripts'
  | 'video_too_short'
  | 'video_too_long'
  | 'video_not_portrait'
  | 'video_too_large'
  | 'video_unreadable'
  | 'video_not_mp4'
  | 'video_not_faststart'
  | 'video_codec_unsupported'
  | 'video_dimensions'
  | 'poster_invalid'
  | 'poster_too_large';

export interface Problem {
  code: ProblemCode;
  message: string;
  path?: string;
  line?: number;
}

export function problem(
  code: ProblemCode,
  message: string,
  at: { path?: string; line?: number } = {},
): Problem {
  return { code, message, ...at };
}
