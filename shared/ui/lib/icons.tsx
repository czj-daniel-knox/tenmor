import React from 'react';
import codexDark from '../agents/codex-unplated.png';
import codexLight from '../agents/codex-lightunplated.png';
import antigravityIcon from '../agents/antigravity.png';
import piIcon from '../agents/pi.svg';
import deepseekIcon from '../agents/deepseek.svg';
import brandIcon from '../brand-icon.png';

// Lobe Icons (MIT) — 精选 AI/Agent 品牌矢量图标
import claudeBrand from '../assets/brands/claude-color.svg';
import geminiBrand from '../assets/brands/gemini-color.svg';
import openaiBrand from '../assets/brands/openai.svg';
import qwenBrand from '../assets/brands/qwen-color.svg';
import kimiLightBrand from '../assets/brands/kimi-color.svg';
import kimiDarkBrand from '../assets/brands/kimi-dark.svg';
import zhipuBrand from '../assets/brands/zhipu-color.svg';
import copilotBrand from '../assets/brands/githubcopilot.svg';
import ollamaBrand from '../assets/brands/ollama.svg';
import openrouterBrand from '../assets/brands/openrouter.svg';
import mistralBrand from '../assets/brands/mistral-color.svg';
import grokBrand from '../assets/brands/grok.svg';
import minimaxBrand from '../assets/brands/minimax-color.svg';
import doubaoBrand from '../assets/brands/doubao-color.svg';
import cursorBrand from '../assets/brands/cursor.svg';
import windsurfBrand from '../assets/brands/windsurf.svg';

// Phosphor Icons (MIT) — 精选双色 (duotone) 图标用于空状态、设置导航与视觉锚点
import {
  SlidersHorizontal as PhSliders,
  PaintBrushBroad as PhPalette,
  PlugsConnected as PhPlugs,
  BookOpenText as PhPlaybooks,
  AppWindow as PhTools,
  ShieldCheck as PhShield,
  ChartDonut as PhUsage,
  HardDrives as PhStorage,
  Keyboard as PhKeyboard,
  Info as PhInfo,
  ChatsTeardrop as PhChats,
  FolderOpen as PhFolder,
  Sparkle as PhSparkle,
  MagnifyingGlass as PhSearch,
  Stack as PhLayers,
  GitDiff as PhDiff,
  CheckCircle as PhCheckCircle,
  Pulse as PhActivity,
  FileText as PhFileText,
  Notebook as PhNotebook,
  UsersThree as PhUsers,
  Tray as PhInbox,
} from '@phosphor-icons/react';

import {
  Bookmark, BookmarkCheck, ChevronsUpDown, PanelLeft, PanelRight, Search, ChevronDown, ChevronRight, ChevronLeft, ChevronUp,
  Plus, SquarePen, ArrowUp, Square, X, FolderOpen, Folder, Settings, Users, UserPlus, Check, CircleCheck, Archive, ArchiveRestore,
  Clipboard, Copy, Quote, Ellipsis, FileText, FileCode, Paperclip, History, TriangleAlert, File, Pin, PinOff, ExternalLink,
  LoaderCircle, MessageSquare, MessagesSquare, ListFilter, ListChecks, Inbox, Activity, FileDiff, RefreshCw, Clock, ShieldCheck,
  Shield, AtSign, CircleHelp, Sun, Moon, Monitor, KeyRound, SlidersHorizontal, Database, Keyboard, Info, HardDrive, Paintbrush,
  Box, BrainCircuit, Network, Plug, Globe, Terminal, CodeXml, Eye, EyeOff, Trash2, Pencil, ArrowDown, ArrowRight, ArrowLeft,
  ArrowUpRight, RotateCcw, LayoutGrid, Bot, Sparkles, BookOpen, StickyNote, Pause, CheckCheck, Laptop, Cloud, Lock, Unplug,
  FolderPlus, Command, GitBranch, FilePlus2, Link2, Menu, Layers, ScrollText, Timer, ScanEye, LocateFixed, ZoomIn, Zap,
  Infinity as InfinityIcon, MessageCircle,
} from 'lucide';
import type { Connection, Participant } from '../types.ts';

type IconNodeTuple = [string, Record<string, string | number>];

const customIcons: Record<string, IconNodeTuple[]> = {
  CopyClean: [
    ['rect', { x: '8.5', y: '3.75', width: '11', height: '13.5', rx: '2.2' }],
    ['path', { d: 'M5.5 8.5v9.2A2.3 2.3 0 0 0 7.8 20h7.7' }],
  ],
  ForkBranch: [
    ['path', { d: 'M14.5 20V5' }],
    ['path', { d: 'M11 8.5 14.5 5 18 8.5' }],
    ['path', { d: 'M14.5 16c0-2.9-2.1-4.5-5.7-4.5H5.5' }],
    ['path', { d: 'M8.5 8.5 5.5 11.5l3 3' }],
  ],
  QuoteClean: [
    ['path', { d: 'M9 14 4 9l5-5' }],
    ['path', { d: 'M20 19v-6a4 4 0 0 0-4-4H4' }],
  ],
  BookmarkSolid: [
    ['path', { d: 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z', fill: 'currentColor' }],
  ],
};

const iconRegistry: Record<string, IconNodeTuple[]> = {
  ...customIcons,
  Bookmark, BookmarkCheck, ChevronsUpDown, PanelLeft, PanelRight, Search, ChevronDown, ChevronRight, ChevronLeft, ChevronUp,
  Plus, SquarePen, ArrowUp, Square, X, FolderOpen, Folder, Settings, Users, UserPlus, Check, CircleCheck, Archive, ArchiveRestore,
  Clipboard, Copy, Quote, Ellipsis, FileText, FileCode, Paperclip, History, TriangleAlert, File, Pin, PinOff, ExternalLink,
  LoaderCircle, MessageSquare, MessagesSquare, ListFilter, ListChecks, Inbox, Activity, FileDiff, RefreshCw, Clock, ShieldCheck,
  Shield, AtSign, CircleHelp, Sun, Moon, Monitor, KeyRound, SlidersHorizontal, Database, Keyboard, Info, HardDrive, Paintbrush,
  Box, BrainCircuit, Network, Plug, Globe, Terminal, CodeXml, Eye, EyeOff, Trash2, Pencil, ArrowDown, ArrowRight, ArrowLeft,
  ArrowUpRight, RotateCcw, LayoutGrid, Bot, Sparkles, BookOpen, StickyNote, Pause, CheckCheck, Laptop, Cloud, Lock, Unplug,
  FolderPlus, Command, GitBranch, FilePlus2, Link2, Menu, Layers, ScrollText, Timer, ScanEye, LocateFixed, ZoomIn, Zap,
  Infinity: InfinityIcon, MessageCircle,
} as Record<string, IconNodeTuple[]>;

const DUOTONE_MAP: Record<string, React.ComponentType<{ size?: number; weight?: 'duotone' | 'regular' | 'bold' | 'fill'; className?: string }>> = {
  SlidersHorizontal: PhSliders,
  Paintbrush: PhPalette,
  Plug: PhPlugs,
  BookOpen: PhPlaybooks,
  Laptop: PhTools,
  ShieldCheck: PhShield,
  Activity: PhUsage,
  HardDrive: PhStorage,
  Keyboard: PhKeyboard,
  Info: PhInfo,
  MessageCircle: PhChats,
  MessagesSquare: PhChats,
  MessageSquare: PhChats,
  FolderOpen: PhFolder,
  Sparkles: PhSparkle,
  Search: PhSearch,
  Layers: PhLayers,
  FileDiff: PhDiff,
  CircleCheck: PhCheckCircle,
  ListChecks: PhActivity,
  FileText: PhFileText,
  StickyNote: PhNotebook,
  Users: PhUsers,
  Inbox: PhInbox,
};

export const DuotoneIcon: React.FC<{ name: string; size?: number; className?: string }> = ({
  name,
  size = 16,
  className = '',
}) => {
  const Comp = DUOTONE_MAP[name];
  if (!Comp) return <Icon name={name} size={size} className={className} />;
  return <Comp size={size} weight="duotone" className={className ? `ico ph-duo ${className}` : 'ico ph-duo'} />;
};

export function iconHtml(name: string, size = 16, cls = ''): string {
  const body = iconRegistry[name] || iconRegistry.Info;
  const sw = cls.includes('bold') ? '2' : cls.includes('thin') ? '1.45' : '1.55';
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
  return `<svg class="ico ${cls}" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${body.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}/>`).join('')}</svg>`;
}

export const Icon: React.FC<{ name: string; size?: number; className?: string }> = ({
  name,
  size = 16,
  className = '',
}) => {
  const body = iconRegistry[name] || iconRegistry.Info;
  const sw = className.includes('bold') ? 2 : className.includes('thin') ? 1.45 : 1.55;
  return (
    <svg
      className={className ? `ico ${className}` : 'ico'}
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {body.map(([tag, attrs], i) => React.createElement(tag, { ...attrs, key: i }))}
    </svg>
  );
};

export const BrandLogo: React.FC<{ size?: number }> = ({ size = 26 }) => (
  <img
    className="brand"
    width={size}
    height={size}
    src={brandIcon}
    alt=""
    aria-hidden="true"
    draggable={false}
  />
);

export const NavWordmark: React.FC = () => (
  <strong className="brand-wordmark" aria-label="榫合 | Tenmor">
    <span className="bw-zh">榫合</span>
    <span className="bw-bar" aria-hidden="true" />
    <span className="bw-en">Tenmor</span>
  </strong>
);

export const GreetingLockup: React.FC = () => (
  <div className="greeting-brand">
    <h1 className="sr-only">榫合 | Tenmor</h1>
    <svg
      className="greeting-lockup"
      viewBox="0 0 600 124"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="榫合 | Tenmor — Agent 协作室 · Where Agents Work Together"
    >
      <defs>
        <linearGradient id="tenmor-g-zh" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--brand-zh-a,#4b44e0)" />
          <stop offset="55%" stopColor="var(--brand-zh-b,#7f52d6)" />
          <stop offset="100%" stopColor="var(--brand-zh-c,#be5aa8)" />
        </linearGradient>
        <linearGradient id="tenmor-g-bar" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#F6B97A" />
          <stop offset="50%" stopColor="#E484A0" />
          <stop offset="100%" stopColor="#9B7BE8" />
        </linearGradient>
        <linearGradient id="tenmor-g-en" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#F6934B" />
          <stop offset="28%" stopColor="#EE5E86" />
          <stop offset="62%" stopColor="#8075F0" />
          <stop offset="100%" stopColor="#1EC2B0" />
        </linearGradient>
        <linearGradient id="tenmor-sheen-grad" x1="0%" y1="0%" x2="100%" y2="28%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="36%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0.72" />
          <stop offset="64%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <mask id="tenmor-word-mask">
          <text x="122" y="61" fontFamily="'Microsoft YaHei UI','PingFang SC',sans-serif" fontSize="48" fontWeight="800" fill="#fff" letterSpacing="2">
            榫合
          </text>
          <rect x="239" y="25" width="3" height="39" rx="1.5" fill="#fff" />
          <text x="256" y="63" fontFamily="'Segoe Script','Brush Script MT','Lucida Handwriting',cursive" fontSize="53" fontWeight="700" fontStyle="italic" fill="#fff" letterSpacing="-0.8">
            Tenmor
          </text>
        </mask>
      </defs>
      <g className="brand-word-group">
        <text x="122" y="61" fontFamily="'Microsoft YaHei UI','PingFang SC',sans-serif" fontSize="48" fontWeight="800" fill="url(#tenmor-g-zh)" letterSpacing="2">
          榫合
        </text>
        <rect x="239" y="25" width="3" height="39" rx="1.5" fill="url(#tenmor-g-bar)" />
        <text x="256" y="63" fontFamily="'Segoe Script','Brush Script MT','Lucida Handwriting',cursive" fontSize="53" fontWeight="700" fontStyle="italic" fill="url(#tenmor-g-en)" letterSpacing="-0.8">
          Tenmor
        </text>
      </g>
      <g mask="url(#tenmor-word-mask)" className="brand-sheen-wrap">
        <rect className="brand-sheen" x="-260" y="6" width="240" height="76" fill="url(#tenmor-sheen-grad)" />
      </g>
      <g transform="translate(46,87)">
        <path className="spark spark-a" d="M12 0 L14.8 9.2 L24 12 L14.8 14.8 L12 24 L9.2 14.8 L0 12 L9.2 9.2 Z" fill="#A78BFA" />
        <path className="spark spark-b" d="M27 -4 L28.4 0.6 L33 2 L28.4 3.4 L27 8 L25.6 3.4 L21 2 L25.6 0.6 Z" fill="#FDBA74" />
        <circle className="spark spark-c" cx="24" cy="20" r="2.2" fill="#5EEAD4" />
      </g>
      <text x="300" y="104" textAnchor="middle" fontFamily="'Geist','Microsoft YaHei UI','Segoe UI',sans-serif" fontSize="18" fontWeight="500" fill="currentColor" letterSpacing="0.4">
        Agent 协作室 · Where Agents Work Together
      </text>
      <g transform="translate(522,85)">
        <path className="spark spark-d" d="M18 2 L20.8 11.2 L30 14 L20.8 16.8 L18 26 L15.2 16.8 L6 14 L15.2 11.2 Z" fill="#FDBA74" />
        <path className="spark spark-e" d="M5 -2 L6.3 2.2 L10.5 3.5 L6.3 4.8 L5 9 L3.7 4.8 L-0.5 3.5 L3.7 2.2 Z" fill="#A78BFA" />
        <path className="spark spark-f" d="M6 19 L7.1 22.6 L10.6 23.7 L7.1 24.8 L6 28.4 L4.9 24.8 L1.4 23.7 L4.9 22.6 Z" fill="#5EEAD4" />
      </g>
    </svg>
  </div>
);

type BrandMatch = { src: string; darkSrc?: string; mono?: boolean; id: string };

const BRAND_RULES: Array<[RegExp, BrandMatch]> = [
  [/\b(?:deepseek|dsh)\b/i, { id: 'deepseek', src: deepseekIcon }],
  [/\b(?:claude|anthropic|sonnet|opus|haiku)\b/i, { id: 'claude', src: claudeBrand }],
  [/\b(?:gemini|google)\b/i, { id: 'gemini', src: geminiBrand }],
  [/\b(?:qwen|tongyi|dashscope)\b/i, { id: 'qwen', src: qwenBrand }],
  [/\b(?:kimi|moonshot)\b/i, { id: 'kimi', src: kimiLightBrand, darkSrc: kimiDarkBrand }],
  [/\b(?:zhipu|glm|bigmodel|chatglm)\b/i, { id: 'zhipu', src: zhipuBrand }],
  [/\b(?:copilot|github-copilot)\b/i, { id: 'copilot', src: copilotBrand, mono: true }],
  [/\b(?:ollama)\b/i, { id: 'ollama', src: ollamaBrand, mono: true }],
  [/\b(?:openrouter)\b/i, { id: 'openrouter', src: openrouterBrand, mono: true }],
  [/\b(?:mistral|mixtral|codestral)\b/i, { id: 'mistral', src: mistralBrand }],
  [/\b(?:grok|xai)\b/i, { id: 'grok', src: grokBrand, mono: true }],
  [/\b(?:minimax|abab)\b/i, { id: 'minimax', src: minimaxBrand }],
  [/\b(?:doubao|ark|volcengine)\b/i, { id: 'doubao', src: doubaoBrand }],
  [/\b(?:cursor)\b/i, { id: 'cursor', src: cursorBrand, mono: true }],
  [/\b(?:windsurf|codeium)\b/i, { id: 'windsurf', src: windsurfBrand, mono: true }],
  [/\b(?:openai|gpt|chatgpt|o1|o3|o4)\b/i, { id: 'openai', src: openaiBrand, mono: true }],
];

function matchBrandIcon(text: string): BrandMatch | null {
  if (!text) return null;
  for (const [re, match] of BRAND_RULES) {
    if (re.test(text)) return match;
  }
  return null;
}

export const ModelBrandIcon: React.FC<{ model?: string; fallbackAgent?: any; size?: number; members?: Participant[]; connections?: Connection[] }> = ({
  model,
  fallbackAgent,
  size = 16,
  members = [],
  connections = [],
}) => {
  const hit = matchBrandIcon(model || '');
  if (hit) {
    const style = { ['--sz' as any]: `${size}px` } as React.CSSProperties;
    return (
      <span className={`avatar installed ${hit.id} brand-${hit.id}${hit.mono ? ' mono-brand' : ''}`} style={style} aria-hidden="true">
        {hit.darkSrc ? (
          <>
            <img className="for-light" src={hit.src} alt="" />
            <img className="for-dark" src={hit.darkSrc} alt="" />
          </>
        ) : (
          <img src={hit.src} alt="" />
        )}
      </span>
    );
  }
  return <Avatar agent={fallbackAgent} size={size} members={members} connections={connections} />;
};

export const Avatar: React.FC<{
  agent: any;
  size?: number;
  members?: Participant[];
  connections?: Connection[];
}> = ({ agent, size = 24, members = [], connections = [] }) => {
  const kind = typeof agent === 'string' ? agent : (agent?.sender || agent?.member_kind || agent?.kind);
  const pid = typeof agent === 'object' ? (agent?.member_id || agent?.participant_id) : '';
  const participant = pid ? members.find((p) => p.id === pid) : (typeof agent === 'object' ? agent : null);
  const conn = participant?.connection_id
    ? connections.find((c) => c.id === participant.connection_id) || agent
    : (typeof agent === 'object' ? agent : null);
  const brandText = [
    conn?.id,
    conn?.name,
    conn?.member_name,
    conn?.source,
    conn?.base_url,
    conn?.model,
    participant?.model,
    String(conn?.executable || '').split(/[\\/]/).pop(),
  ].join(' ');
  const style = { ['--sz' as any]: `${size}px` } as React.CSSProperties;

  if (kind === 'codex') {
    return (
      <span className="avatar installed codex" style={style} aria-hidden="true">
        <img className="for-light" src={codexLight} alt="" />
        <img className="for-dark" src={codexDark} alt="" />
      </span>
    );
  }
  if (kind === 'antigravity' || kind === 'pi') {
    return (
      <span className={`avatar installed ${kind}`} style={style} aria-hidden="true">
        <img src={kind === 'pi' ? piIcon : antigravityIcon} alt="" />
      </span>
    );
  }
  const hit = matchBrandIcon(brandText);
  if (hit) {
    return (
      <span className={`avatar installed ${hit.id} brand-${hit.id}${hit.mono ? ' mono-brand' : ''}`} style={style} aria-hidden="true">
        {hit.darkSrc ? (
          <>
            <img className="for-light" src={hit.src} alt="" />
            <img className="for-dark" src={hit.darkSrc} alt="" />
          </>
        ) : (
          <img src={hit.src} alt="" />
        )}
      </span>
    );
  }
  return (
    <span className={`avatar ${kind === 'api' ? 'api' : 'acp'}`} style={style} aria-hidden="true">
      <Icon name={kind === 'api' ? 'Globe' : 'Bot'} size={Math.floor(size * 0.68)} />
    </span>
  );
};

export const MiniRing: React.FC<{ left: number; size?: number }> = ({ left, size = 16 }) => {
  const v = Math.min(100, Math.max(Math.round(left || 0), 0));
  const stroke = v <= 10 ? '#ef5858' : v <= 25 ? '#e59938' : '#52b35e';
  return (
    <svg className="ring" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" opacity=".2" strokeWidth="3" />
      <circle
        cx="12"
        cy="12"
        r="9"
        pathLength={100}
        strokeDasharray={`${v} 100`}
        fill="none"
        stroke={stroke}
        strokeWidth="3"
        strokeLinecap="round"
        transform="rotate(-90,12,12)"
      />
    </svg>
  );
};

export const DonutRing: React.FC<{ left: number; size?: number }> = ({ left, size = 26 }) => {
  const v = Math.min(100, Math.max(Math.round(left || 0), 0));
  const stroke = v <= 10 ? '#ef5858' : v <= 25 ? '#e59938' : '#56b359';
  return (
    <svg className="quota-donut" width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <circle className="qd-track" cx="14" cy="14" r="10.5" fill="none" strokeWidth="3.2" />
      <circle
        className="qd-arc"
        cx="14"
        cy="14"
        r="10.5"
        pathLength={100}
        strokeDasharray={`${v} 100`}
        fill="none"
        stroke={stroke}
        strokeWidth="3.2"
        strokeLinecap="round"
        transform="rotate(-90,14,14)"
      />
    </svg>
  );
};

export const AppBrandIcon: React.FC<{ appId?: string; size?: number }> = ({ appId = 'system', size = 15 }) => {
  const id = String(appId || 'system').toLowerCase();
  if (id === 'vscode') {
    return (
      <svg className="app-ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#007ACC" d="M17.5 2.2 7.8 11l-4-3L2 9.4l3.6 2.6L2 14.6 3.8 16l4-3 9.7 8.8L22 19.7V4.3L17.5 2.2z" />
        <path fill="#1F9CF0" d="M17.5 2.2v19.6L22 19.7V4.3L17.5 2.2z" />
        <path fill="#0065A9" d="M17.5 6.8 11.4 12l6.1 5.2V6.8z" />
      </svg>
    );
  }
  if (id === 'word') {
    return (
      <svg className="app-ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="4.5" fill="#185ABD" />
        <path fill="#fff" d="M6.4 7.5h2.1l1.5 6.3 1.6-6.3h1.8l1.6 6.3 1.5-6.3h2.1l-2.5 9.2h-2l-1.6-5.9-1.6 5.9h-2L6.4 7.5z" />
      </svg>
    );
  }
  if (id === 'excel') {
    return (
      <svg className="app-ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="4.5" fill="#107C41" />
        <path fill="#fff" d="M7.2 7.5h2.4l2.4 3.5 2.4-3.5h2.4l-3.6 4.7 3.7 4.8h-2.4L12 13.4 9.5 17H7.1l3.7-4.8-3.6-4.7z" />
      </svg>
    );
  }
  if (id === 'wps') {
    return (
      <svg className="app-ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="4.5" fill="#E64A3B" />
        <path fill="#fff" d="M6 8h2.2l1.8 5.6L12 9.2l2 4.4L15.8 8H18l-3 8.8h-1.8L12 12.6l-1.2 4.2H9L6 8z" />
      </svg>
    );
  }
  if (id === 'jianying') {
    return (
      <svg className="app-ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="4.5" fill="#181A1F" />
        <path fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M7 8l10 8M17 8L7 16" />
      </svg>
    );
  }
  return <Icon name="ExternalLink" size={Math.max(11, size - 1)} />;
};

export const EmptyMini: React.FC<{ icon: string; title: string; note?: string; children?: React.ReactNode }> = ({
  icon,
  title,
  note = '',
  children,
}) => (
  <div className="empty-mini">
    <span className="empty-orb" aria-hidden="true">
      <DuotoneIcon name={icon} size={22} />
    </span>
    <b>{title}</b>
    {note && <span>{note}</span>}
    {children}
  </div>
);
