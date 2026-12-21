// Universal URL & media source resolver ("Any link works") + bilingual error classifier.
import crypto from 'node:crypto';
import path from 'node:path';

const VIDEO_EXT_RE = /\.(mp4|mov|webm|mkv|m4v)$/i;
const AUDIO_EXT_RE = /\.(mp3|m4a|wav|ogg|flac|aac|opus)$/i;

export function sanitizeExtractorId(str = '') {
  return String(str || 'media')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32) || 'media';
}

export function extractYoutubeId(url = '') {
  const s = String(url || '').trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([a-zA-Z0-9_-]{11})(?:[/?#]|$)/);
      if (m) return m[1];
    }
  } catch {
    return null;
  }
  return null;
}

export function extractPlaylistId(url = '') {
  try {
    const u = new URL(String(url || '').trim());
    const list = u.searchParams.get('list');
    return list && /^[a-zA-Z0-9_-]+$/.test(list) ? list : null;
  } catch {
    return null;
  }
}

export function resolveSourceInput(rawUrl = '') {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return { ok: false, code: 'empty', error: 'Please paste a video link.' };

  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { ok: false, code: 'invalid_url', error: 'That does not look like a valid http(s) URL.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, code: 'invalid_protocol', error: 'Only http:// and https:// links are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, code: 'credentials_in_url', error: 'Links with embedded credentials are not supported.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const playlistId = extractPlaylistId(cleaned);

  // Explicitly block DRM subscription streaming services (never circumvent DRM).
  if (/(^|\.)(netflix\.com|disneyplus\.com|primevideo\.com|tv\.apple\.com|watcha\.com|tving\.com|wavve\.com|coupangplay\.com)$/.test(host)) {
    return {
      ok: false,
      code: 'drm',
      error: 'DRM-protected streaming services are not supported. Upload a local file you own instead.',
    };
  }

  const ytId = extractYoutubeId(cleaned);
  if (ytId) {
    return {
      ok: true,
      kind: 'youtube',
      extractor: 'youtube',
      label: 'YouTube',
      sourceId: ytId,
      canonicalUrl: `https://www.youtube.com/watch?v=${ytId}`,
      originalUrl: cleaned,
      playlistId: playlistId || '',
      hasPlaylist: Boolean(playlistId),
      isAudioOnly: false,
      needsLocalVideoPlayer: false,
    };
  }
  if (host.includes('youtube.com') && (playlistId || /^\/(?:@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)(?:\/|$)/.test(parsed.pathname))) {
    return {
      ok: true,
      kind: 'youtube-playlist',
      extractor: 'youtube',
      label: playlistId ? 'YouTube Playlist' : 'YouTube Channel',
      sourceId: sanitizeExtractorId(playlistId || parsed.pathname),
      canonicalUrl: cleaned,
      originalUrl: cleaned,
      playlistId: playlistId || '',
      hasPlaylist: true,
      isAudioOnly: false,
      needsLocalVideoPlayer: false,
    };
  }

  if (host === 'drive.google.com' || host === 'docs.google.com') {
    const fileM = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const id = fileM?.[1] || parsed.searchParams.get('id') || '';
    if (id && /^[a-zA-Z0-9_-]+$/.test(id)) {
      return {
        ok: true,
        kind: 'direct',
        extractor: 'gdrive',
        label: 'Google Drive',
        sourceId: sanitizeExtractorId(id),
        canonicalUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`,
        originalUrl: cleaned,
        playlistId: '',
        hasPlaylist: false,
        isAudioOnly: false,
        needsLocalVideoPlayer: true,
      };
    }
  }

  if (host === 'dropbox.com' || host === 'dl.dropboxusercontent.com') {
    const dlUrl = new URL(cleaned);
    dlUrl.searchParams.set('dl', '1');
    const hash = crypto.createHash('sha1').update(cleaned).digest('hex').slice(0, 10);
    const extAudio = AUDIO_EXT_RE.test(dlUrl.pathname);
    return {
      ok: true,
      kind: 'direct',
      extractor: 'dropbox',
      label: extAudio ? 'Dropbox Audio' : 'Dropbox',
      sourceId: hash,
      canonicalUrl: dlUrl.toString(),
      originalUrl: cleaned,
      playlistId: '',
      hasPlaylist: false,
      isAudioOnly: extAudio,
      needsLocalVideoPlayer: !extAudio,
    };
  }

  if (VIDEO_EXT_RE.test(parsed.pathname) || AUDIO_EXT_RE.test(parsed.pathname)) {
    const isAudio = AUDIO_EXT_RE.test(parsed.pathname);
    const ext = path.extname(parsed.pathname).replace('.', '').toUpperCase() || 'MEDIA';
    const hash = crypto.createHash('sha1').update(cleaned).digest('hex').slice(0, 10);
    return {
      ok: true,
      kind: 'direct',
      extractor: isAudio ? 'audio' : 'direct',
      label: isAudio ? `Direct Audio (${ext})` : `Direct Video (${ext})`,
      sourceId: hash,
      canonicalUrl: cleaned,
      originalUrl: cleaned,
      playlistId: '',
      hasPlaylist: false,
      isAudioOnly: isAudio,
      needsLocalVideoPlayer: !isAudio,
    };
  }

  let extractor = sanitizeExtractorId(host.split('.')[0]);
  let label = host;
  let isAudioOnly = false;
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    extractor = 'vimeo';
    label = 'Vimeo';
  } else if (host.endsWith('ted.com')) {
    extractor = 'ted';
    label = 'TED';
  } else if (host === 'x.com' || host === 'twitter.com' || host === 'mobile.twitter.com') {
    extractor = 'twitter';
    label = 'X';
  } else if (host.endsWith('reddit.com') || host === 'v.redd.it') {
    extractor = 'reddit';
    label = 'Reddit';
  } else if (host.endsWith('soundcloud.com') || host === 'on.soundcloud.com') {
    extractor = 'soundcloud';
    label = 'SoundCloud';
    isAudioOnly = true;
  } else if (host === 'dailymotion.com' || host === 'dai.ly') {
    extractor = 'dailymotion';
    label = 'Dailymotion';
  } else if (host.endsWith('twitch.tv')) {
    extractor = 'twitch';
    label = 'Twitch';
  } else if (/\.(rss|xml)$/i.test(parsed.pathname) || /podcast|feed/i.test(cleaned)) {
    extractor = 'podcast';
    label = 'Podcast';
    isAudioOnly = true;
  }

  const hash = crypto.createHash('sha1').update(cleaned).digest('hex').slice(0, 10);
  const segId = parsed.pathname.split('/').filter(Boolean).pop();
  const shortId = sanitizeExtractorId(segId && segId.length >= 4 && segId.length <= 24 ? segId : hash);

  return {
    ok: true,
    kind: 'ytdlp',
    extractor,
    label,
    sourceId: `${shortId}_${hash.slice(0, 4)}`,
    canonicalUrl: cleaned,
    originalUrl: cleaned,
    playlistId: playlistId || '',
    hasPlaylist: Boolean(playlistId),
    isAudioOnly,
    needsLocalVideoPlayer: !isAudioOnly,
  };
}

export function classifyDownloadError(rawMessage = '', lang = 'ko') {
  const msg = String(rawMessage || '');
  const ko = String(lang || 'ko').startsWith('ko');
  if (/Job cancelled/i.test(msg)) {
    return ko ? '작업을 중간에 멈췄어요.' : 'Job was cancelled.';
  }
  if (/DRM|Widevine|protected|encrypted|fairplay|playready/i.test(msg)) {
    return ko ? '보호된 영상이라 지원하지 않아요.' : 'Protected/DRM video is not supported.';
  }
  if (/geo-restricted|not available in your country|in your country/i.test(msg)) {
    return ko ? '지역 제한이 걸린 영상이라 가져올 수 없어요.' : 'This video is geo-restricted and cannot be fetched.';
  }
  if (/Private video|Video unavailable|has been removed|404 Not Found|does not exist|copyright claim/i.test(msg)) {
    return ko ? '비공개이거나 삭제된 영상이라 가져올 수 없어요.' : 'This video is private or has been removed.';
  }
  if (/Sign in|login|logged-in|cookies|authentication|members-only|account|401|403 Forbidden/i.test(msg)) {
    return ko
      ? '로그인해야 볼 수 있는 링크예요. 영상 파일로 직접 올려 주세요.'
      : 'This link requires login. Upload a local media file instead.';
  }
  if (/Unsupported URL|No video formats found|Unable to extract|415 Unsupported/i.test(msg)) {
    return ko
      ? '자동 가져오기를 지원하지 않는 링크예요. 파일(MP4/MOV)로 올려 주세요.'
      : 'This site is not supported automatically. Upload an MP4/MOV file instead.';
  }
  if (/HTTP Error 429|Too Many Requests/i.test(msg)) {
    return ko
      ? '요청이 많아 잠시 막혔어요. 잠시 뒤 다시 시도해 주세요.'
      : 'Rate-limited (429). Please retry in a moment.';
  }
  return '';
}

export function buildAudioFormatSelector(sourceLang = 'auto') {
  const lang = String(sourceLang || '').toLowerCase().split(/[-_]/)[0];
  if (lang && lang !== 'auto' && lang !== 'und') {
    return `ba[format_note*=original]/ba[language^=${lang}]/ba/best`;
  }
  return 'ba[format_note*=original]/ba[language^=en]/ba/best';
}

export function buildVideoFormatSelector() {
  return 'bv*[height<=1080]+ba[format_note*=original]/bv*[height<=1080]+ba/b[height<=1080]/b';
}
