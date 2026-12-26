import React from 'react';

// Catppuccin Icons (MIT) — Latte (浅色) & Mocha (深色) 双主题文件类型图标
import lTs from '../assets/filetypes/latte/typescript.svg';
import mTs from '../assets/filetypes/mocha/typescript.svg';
import lTsx from '../assets/filetypes/latte/typescript-react.svg';
import mTsx from '../assets/filetypes/mocha/typescript-react.svg';
import lJs from '../assets/filetypes/latte/javascript.svg';
import mJs from '../assets/filetypes/mocha/javascript.svg';
import lJsx from '../assets/filetypes/latte/javascript-react.svg';
import mJsx from '../assets/filetypes/mocha/javascript-react.svg';
import lPy from '../assets/filetypes/latte/python.svg';
import mPy from '../assets/filetypes/mocha/python.svg';
import lCs from '../assets/filetypes/latte/csharp.svg';
import mCs from '../assets/filetypes/mocha/csharp.svg';
import lJson from '../assets/filetypes/latte/json.svg';
import mJson from '../assets/filetypes/mocha/json.svg';
import lYaml from '../assets/filetypes/latte/yaml.svg';
import mYaml from '../assets/filetypes/mocha/yaml.svg';
import lMd from '../assets/filetypes/latte/markdown.svg';
import mMd from '../assets/filetypes/mocha/markdown.svg';
import lTex from '../assets/filetypes/latte/latex.svg';
import mTex from '../assets/filetypes/mocha/latex.svg';
import lCss from '../assets/filetypes/latte/css.svg';
import mCss from '../assets/filetypes/mocha/css.svg';
import lHtml from '../assets/filetypes/latte/html.svg';
import mHtml from '../assets/filetypes/mocha/html.svg';
import lDb from '../assets/filetypes/latte/database.svg';
import mDb from '../assets/filetypes/mocha/database.svg';
import lBash from '../assets/filetypes/latte/bash.svg';
import mBash from '../assets/filetypes/mocha/bash.svg';
import lPs from '../assets/filetypes/latte/powershell.svg';
import mPs from '../assets/filetypes/mocha/powershell.svg';
import lGit from '../assets/filetypes/latte/git.svg';
import mGit from '../assets/filetypes/mocha/git.svg';
import lImg from '../assets/filetypes/latte/image.svg';
import mImg from '../assets/filetypes/mocha/image.svg';
import lAudio from '../assets/filetypes/latte/audio.svg';
import mAudio from '../assets/filetypes/mocha/audio.svg';
import lVideo from '../assets/filetypes/latte/video.svg';
import mVideo from '../assets/filetypes/mocha/video.svg';
import lPdf from '../assets/filetypes/latte/pdf.svg';
import mPdf from '../assets/filetypes/mocha/pdf.svg';
import lWord from '../assets/filetypes/latte/ms-word.svg';
import mWord from '../assets/filetypes/mocha/ms-word.svg';
import lExcel from '../assets/filetypes/latte/ms-excel.svg';
import mExcel from '../assets/filetypes/mocha/ms-excel.svg';
import lCsv from '../assets/filetypes/latte/csv.svg';
import mCsv from '../assets/filetypes/mocha/csv.svg';
import lZip from '../assets/filetypes/latte/zip.svg';
import mZip from '../assets/filetypes/mocha/zip.svg';
import lText from '../assets/filetypes/latte/text.svg';
import mText from '../assets/filetypes/mocha/text.svg';
import lSvg from '../assets/filetypes/latte/svg.svg';
import mSvg from '../assets/filetypes/mocha/svg.svg';
import lXml from '../assets/filetypes/latte/xml.svg';
import mXml from '../assets/filetypes/mocha/xml.svg';
import lRust from '../assets/filetypes/latte/rust.svg';
import mRust from '../assets/filetypes/mocha/rust.svg';
import lGo from '../assets/filetypes/latte/go.svg';
import mGo from '../assets/filetypes/mocha/go.svg';
import lJava from '../assets/filetypes/latte/java.svg';
import mJava from '../assets/filetypes/mocha/java.svg';
import lDocker from '../assets/filetypes/latte/docker.svg';
import mDocker from '../assets/filetypes/mocha/docker.svg';
import lFile from '../assets/filetypes/latte/_file.svg';
import mFile from '../assets/filetypes/mocha/_file.svg';

type IconPair = { light: string; dark: string };

const PAIRS: Record<string, IconPair> = {
  ts: { light: lTs, dark: mTs },
  tsx: { light: lTsx, dark: mTsx },
  js: { light: lJs, dark: mJs },
  jsx: { light: lJsx, dark: mJsx },
  py: { light: lPy, dark: mPy },
  cs: { light: lCs, dark: mCs },
  json: { light: lJson, dark: mJson },
  yaml: { light: lYaml, dark: mYaml },
  md: { light: lMd, dark: mMd },
  tex: { light: lTex, dark: mTex },
  css: { light: lCss, dark: mCss },
  html: { light: lHtml, dark: mHtml },
  db: { light: lDb, dark: mDb },
  bash: { light: lBash, dark: mBash },
  ps: { light: lPs, dark: mPs },
  git: { light: lGit, dark: mGit },
  image: { light: lImg, dark: mImg },
  audio: { light: lAudio, dark: mAudio },
  video: { light: lVideo, dark: mVideo },
  pdf: { light: lPdf, dark: mPdf },
  word: { light: lWord, dark: mWord },
  excel: { light: lExcel, dark: mExcel },
  csv: { light: lCsv, dark: mCsv },
  zip: { light: lZip, dark: mZip },
  text: { light: lText, dark: mText },
  svg: { light: lSvg, dark: mSvg },
  xml: { light: lXml, dark: mXml },
  rust: { light: lRust, dark: mRust },
  go: { light: lGo, dark: mGo },
  java: { light: lJava, dark: mJava },
  docker: { light: lDocker, dark: mDocker },
  file: { light: lFile, dark: mFile },
};

const EXT_MAP: Record<string, keyof typeof PAIRS> = {
  ts: 'ts', mts: 'ts', cts: 'ts',
  tsx: 'tsx',
  js: 'js', mjs: 'js', cjs: 'js',
  jsx: 'jsx',
  py: 'py', pyw: 'py', pyi: 'py',
  cs: 'cs', csproj: 'cs', sln: 'cs',
  json: 'json', jsonc: 'json', jsonl: 'json',
  yml: 'yaml', yaml: 'yaml',
  md: 'md', markdown: 'md', mdx: 'md',
  tex: 'tex', bib: 'tex', sty: 'tex', cls: 'tex',
  css: 'css', scss: 'css', less: 'css', sass: 'css',
  html: 'html', htm: 'html',
  sql: 'db', db: 'db', sqlite: 'db', sqlite3: 'db',
  sh: 'bash', bash: 'bash', zsh: 'bash',
  ps1: 'ps', psm1: 'ps', psd1: 'ps', cmd: 'ps', bat: 'ps',
  diff: 'git', patch: 'git',
  svg: 'svg',
  xml: 'xml', xsl: 'xml', plist: 'xml', props: 'xml',
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', ico: 'image', bmp: 'image', avif: 'image',
  mp3: 'audio', wav: 'audio', flac: 'audio', ogg: 'audio', m4a: 'audio', aac: 'audio', opus: 'audio',
  mp4: 'video', webm: 'video', mov: 'video', mkv: 'video', avi: 'video',
  pdf: 'pdf',
  doc: 'word', docx: 'word', rtf: 'word',
  xls: 'excel', xlsx: 'excel',
  csv: 'csv', tsv: 'csv',
  zip: 'zip', tar: 'zip', gz: 'zip', '7z': 'zip', rar: 'zip',
  txt: 'text', log: 'text', ini: 'text', toml: 'text', conf: 'text', env: 'text', cfg: 'text',
  rs: 'rust',
  go: 'go',
  java: 'java', kt: 'java',
  dockerfile: 'docker',
};

const KIND_MAP: Record<string, keyof typeof PAIRS> = {
  image: 'image',
  audio: 'audio',
  video: 'video',
  pdf: 'pdf',
  markdown: 'md',
  spreadsheet: 'excel',
  document: 'word',
  code: 'ts',
  text: 'text',
};

export function resolveFileIconPair(filename?: string, kind?: string): IconPair {
  const clean = String(filename || '').split(/[?#]/)[0].split(/[\\/]/).pop()?.toLowerCase() || '';
  if (clean === 'dockerfile' || clean.startsWith('dockerfile.')) return PAIRS.docker;
  if (clean.startsWith('.git')) return PAIRS.git;
  const dot = clean.lastIndexOf('.');
  if (dot > 0 && dot < clean.length - 1) {
    const ext = clean.slice(dot + 1);
    const key = EXT_MAP[ext];
    if (key) return PAIRS[key];
  }
  if (kind && KIND_MAP[kind]) return PAIRS[KIND_MAP[kind]];
  return PAIRS.file;
}

export const FileTypeIcon: React.FC<{
  name?: string;
  kind?: string;
  size?: number;
  className?: string;
}> = ({ name, kind, size = 15, className = '' }) => {
  const pair = resolveFileIconPair(name, kind);
  return (
    <span
      className={className ? `ft-ico ${className}` : 'ft-ico'}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <img className="for-light" src={pair.light} width={size} height={size} alt="" draggable={false} />
      <img className="for-dark" src={pair.dark} width={size} height={size} alt="" draggable={false} />
    </span>
  );
};

export function fileTypeIconHtml(filename?: string, size = 14): string {
  const pair = resolveFileIconPair(filename);
  return `<span class="ft-ico ft-inline" style="width:${size}px;height:${size}px" aria-hidden="true"><img class="for-light" src="${pair.light}" width="${size}" height="${size}" alt=""/><img class="for-dark" src="${pair.dark}" width="${size}" height="${size}" alt=""/></span>`;
}
