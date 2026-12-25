(() => {
  'use strict';

  /* ==========================================================================
   * Constants & Default State
   * ======================================================================== */
  const STORAGE_KEY = 'shadoweng_settings_v1';
  const IDB_NAME = 'ShadowEngAudioCache';
  const IDB_STORE = 'audio';
  const SPEEDS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5];

  const DEFAULT_SETTINGS = {
    apiUrl: '',
    passcode: '',
    playbackRate: 1,
    displayMode: 'en_ja', // 'en' | 'en_ja' | 'hidden'
    theme: 'light',       // 'light' | 'dark'
    autoPlayNext: true,   // 再生終了後に次の教材へ自動遷移・再生
    demoMode: false
  };

  const state = {
    settings: loadSettings(),
    activeScreen: 'home', // 'home' | 'shadowing' | 'explanation' | 'editor'
    lessons: [],
    selectedCategory: 'ALL',

    // 現在の教材（画面2・3で共有）
    currentLesson: null,
    currentSegments: [],
    currentVocabs: [],
    currentAudioFileId: null,
    audioReady: false,

    // 再生・同期状態
    activeSegmentIndex: -1,
    repeatChunk: false,
    repeatIndex: -1,
    peekedIndex: -1,
    manualScrollUntil: 0,
    isSeeking: false,
    practiceCountedForId: null,
    rafId: null,

    // 音声メモリキャッシュ: Map<audioFileId, blobUrl>
    audioUrlCache: new Map(),
    // 次教材の先読みキャッシュ: Map<lessonId, { lesson, segments, vocabularies }>
    prefetchedLessons: new Map(),
    isAutoAdvancing: false,

    // 画面4：教材エディタ状態
    editor: {
      mode: 'create', // 'create' | 'edit'
      step: 1,
      lessonId: '',
      audioFileId: '',
      audioFile: null,
      audioLocalBlobUrl: null,
      durationSec: null,
      segments: [],
      vocabs: [],
      syncCursor: 0,
      syncSpeed: 1,
      returnTo: 'home' // 'home' | 'shadowing'
    }
  };

  /* ==========================================================================
   * Demo Data (GAS未接続時でも全画面・音声再生・同期エディタを体験可能)
   * ======================================================================== */
  function createDemoLessons() {
    return [
      {
        lesson: {
          lesson_id: 'lsn_0001',
          title: '面接の日程調整（デモ）',
          category: 'TOEIC Part 3',
          source_ref: '20260618_01',
          duration_sec: 18,
          audio_file_id: 'demo_audio_0001',
          explanation_md: '### 音声変化のポイント\n- **Thanks for coming in**: `for` が弱形 /fər/ になり、`coming in` がリンキングします。\n- **Would Thursday afternoon work**: `would` と `Thursday` のつながりを意識してシャドーイングしましょう。',
          practice_count: 3,
          created_at: '2026-06-18 09:00:00',
          updated_at: '2026-06-18 09:00:00'
        },
        segments: [
          {
            segment_id: 'lsn_0001_001',
            lesson_id: 'lsn_0001',
            seq: 1,
            speaker: 'F',
            speaker_name: 'HR Staff',
            start_sec: 0.2,
            end_sec: 4.5,
            text_en: 'Hi Thomas, thank you for applying for the project coordinator position.',
            text_ja: 'こんにちはトーマスさん、プロジェクト・コーディネーター職へのご応募ありがとうございます。',
            note: 'apply for 〜 = 〜に応募する。for は弱く発音されます。'
          },
          {
            segment_id: 'lsn_0001_002',
            lesson_id: 'lsn_0001',
            seq: 2,
            speaker: 'F',
            speaker_name: 'HR Staff',
            start_sec: 4.5,
            end_sec: 9.0,
            text_en: 'We were impressed by your resume and would like to schedule an interview.',
            text_ja: '履歴書を拝見し感銘を受けましたので、面接の日程を調整したいと考えております。',
            note: 'would like to schedule = 日程を調整したい（丁寧表現）。'
          },
          {
            segment_id: 'lsn_0001_003',
            lesson_id: 'lsn_0001',
            seq: 3,
            speaker: 'M',
            speaker_name: 'Thomas',
            start_sec: 9.0,
            end_sec: 13.5,
            text_en: 'Thank you so much. I am very excited about the opportunity.',
            text_ja: 'ありがとうございます。この機会をとても楽しみにしております。',
            note: 'excited about 〜 の t と a がフラップTでつながります。'
          },
          {
            segment_id: 'lsn_0001_004',
            lesson_id: 'lsn_0001',
            seq: 4,
            speaker: 'M',
            speaker_name: 'Thomas',
            start_sec: 13.5,
            end_sec: 17.8,
            text_en: 'Would Thursday afternoon at two o’clock work for your team?',
            text_ja: '木曜日の午後2時は御社のチームのご都合いかがでしょうか？',
            note: 'Does/Would [時間] work for you? = [時間]でご都合いかがですか？TOEIC頻出。'
          }
        ],
        vocabularies: [
          { vocab_id: 'lsn_0001_v01', lesson_id: 'lsn_0001', seq: 1, term: 'project coordinator', pos: '名', meaning: 'プロジェクト調整担当者' },
          { vocab_id: 'lsn_0001_v02', lesson_id: 'lsn_0001', seq: 2, term: 'be impressed by', pos: '熟語', meaning: '〜に感銘を受ける' },
          { vocab_id: 'lsn_0001_v03', lesson_id: 'lsn_0001', seq: 3, term: 'work for ~', pos: '熟語', meaning: '（日時などが）〜にとって都合がよい' }
        ]
      }
    ];
  }

  let demoStore = createDemoLessons();

  /* ==========================================================================
   * DOM References
   * ======================================================================== */
  const audio = document.getElementById('global-audio');

  const screens = {
    home: document.getElementById('screen-home'),
    shadowing: document.getElementById('screen-shadowing'),
    explanation: document.getElementById('screen-explanation'),
    editor: document.getElementById('screen-editor')
  };

  const els = {
    // Home
    demoBadge: document.getElementById('demo-badge'),
    btnRefreshLessons: document.getElementById('btn-refresh-lessons'),
    btnOpenSettings: document.getElementById('btn-open-settings'),
    btnAddLesson: document.getElementById('btn-add-lesson'),
    categoryBar: document.getElementById('category-filter-bar'),
    homeLoading: document.getElementById('home-loading'),
    homeEmpty: document.getElementById('home-empty'),
    homeEmptyTitle: document.getElementById('home-empty-title'),
    homeEmptyDesc: document.getElementById('home-empty-desc'),
    btnEmptySettings: document.getElementById('btn-empty-settings'),
    btnEmptyDemo: document.getElementById('btn-empty-demo'),
    lessonList: document.getElementById('lesson-list'),

    // Shadowing
    btnShadowBack: document.getElementById('btn-shadow-back'),
    shadowTitle: document.getElementById('shadow-lesson-title'),
    shadowMeta: document.getElementById('shadow-lesson-meta'),
    btnOpenExplanation: document.getElementById('btn-open-explanation'),
    btnShadowMenu: document.getElementById('btn-shadow-menu'),
    audioStatusBar: document.getElementById('audio-status-bar'),
    audioStatusText: document.getElementById('audio-status-text'),
    scriptScroll: document.getElementById('script-scroll'),
    scriptList: document.getElementById('script-list'),
    btnResumeAutoscroll: document.getElementById('btn-resume-autoscroll'),
    repeatIndicator: document.getElementById('repeat-indicator'),
    timeCurrent: document.getElementById('time-current'),
    timeDuration: document.getElementById('time-duration'),
    seekBar: document.getElementById('seek-bar'),
    btnRewind3: document.getElementById('btn-rewind-3'),
    btnPlayPause: document.getElementById('btn-play-pause'),
    iconPlay: document.getElementById('icon-play'),
    iconPause: document.getElementById('icon-pause'),
    btnRepeatChunk: document.getElementById('btn-repeat-chunk'),

    // Explanation
    btnExpBack: document.getElementById('btn-exp-back'),
    expTitle: document.getElementById('exp-lesson-title'),
    expSegmentsList: document.getElementById('exp-segments-list'),
    expVocabSection: document.getElementById('exp-vocab-section'),
    expVocabList: document.getElementById('exp-vocab-list'),
    expMdSection: document.getElementById('exp-md-section'),
    expMdContent: document.getElementById('exp-md-content'),
    miniProgressFill: document.getElementById('mini-progress-fill'),
    btnExpClose: document.getElementById('btn-exp-close'),
    btnMiniRewind: document.getElementById('btn-mini-rewind'),
    btnMiniPlay: document.getElementById('btn-mini-play'),

    // Editor
    btnEditorCancel: document.getElementById('btn-editor-cancel'),
    editorHeaderTitle: document.getElementById('editor-header-title'),
    editorHeaderSub: document.getElementById('editor-header-sub'),
    step1Pane: document.getElementById('editor-step-1'),
    step2Pane: document.getElementById('editor-step-2'),
    step3Pane: document.getElementById('editor-step-3'),
    edTitle: document.getElementById('ed-title'),
    edCategory: document.getElementById('ed-category'),
    edSourceRef: document.getElementById('ed-source-ref'),
    edAudioFile: document.getElementById('ed-audio-file'),
    edAudioReq: document.getElementById('ed-audio-req'),
    edAudioLabel: document.getElementById('ed-audio-label'),
    edAudioMeta: document.getElementById('ed-audio-meta'),
    edAudioFileId: document.getElementById('ed-audio-file-id'),
    edExplanation: document.getElementById('ed-explanation'),
    btnStep1Next: document.getElementById('btn-step1-next'),
    bulkEn: document.getElementById('bulk-en'),
    bulkJa: document.getElementById('bulk-ja'),
    btnBulkReplace: document.getElementById('btn-bulk-replace'),
    btnBulkAppend: document.getElementById('btn-bulk-append'),
    btnAddSegment: document.getElementById('btn-add-segment'),
    edSegmentsList: document.getElementById('ed-segments-list'),
    bulkVocab: document.getElementById('bulk-vocab'),
    btnBulkVocab: document.getElementById('btn-bulk-vocab'),
    btnAddVocab: document.getElementById('btn-add-vocab'),
    edVocabsList: document.getElementById('ed-vocabs-list'),
    btnStep2Prev: document.getElementById('btn-step2-prev'),
    btnSaveOnly: document.getElementById('btn-save-only'),
    btnSaveToSync: document.getElementById('btn-save-to-sync'),

    // Sync Editor
    btnSyncPlay: document.getElementById('btn-sync-play'),
    btnSyncRewind: document.getElementById('btn-sync-rewind'),
    btnSyncSpeed: document.getElementById('btn-sync-speed'),
    btnSyncAuto: document.getElementById('btn-sync-auto'),
    btnSyncReset: document.getElementById('btn-sync-reset'),
    syncTimeDisplay: document.getElementById('sync-time-display'),
    syncSeekBar: document.getElementById('sync-seek-bar'),
    syncSegmentsScroll: document.getElementById('sync-segments-scroll'),
    syncSegmentsList: document.getElementById('sync-segments-list'),
    syncNextPreview: document.getElementById('sync-next-preview'),
    btnStampNow: document.getElementById('btn-stamp-now'),
    btnStep3Prev: document.getElementById('btn-step3-prev'),
    btnSaveTimestamps: document.getElementById('btn-save-timestamps'),

    // Settings Modal
    modalSettings: document.getElementById('modal-settings'),
    btnCloseSettings: document.getElementById('btn-close-settings'),
    setApiUrl: document.getElementById('set-api-url'),
    setPasscode: document.getElementById('set-passcode'),
    btnTogglePasscode: document.getElementById('btn-toggle-passcode'),
    setTheme: document.getElementById('set-theme'),
    setAutoPlayNext: document.getElementById('set-autoplay-next'),
    setDemoMode: document.getElementById('set-demo-mode'),
    btnTestConnection: document.getElementById('btn-test-connection'),
    btnSaveSettings: document.getElementById('btn-save-settings'),
    inputImportJson: document.getElementById('input-import-json'),
    btnClearAudioCache: document.getElementById('btn-clear-audio-cache'),

    // Action Sheet
    modalLessonMenu: document.getElementById('modal-lesson-menu'),
    menuOpenSync: document.getElementById('menu-open-sync'),
    menuEditLesson: document.getElementById('menu-edit-lesson'),
    menuIncrementPractice: document.getElementById('menu-increment-practice'),
    menuReloadAudio: document.getElementById('menu-reload-audio'),
    menuDeleteLesson: document.getElementById('menu-delete-lesson'),
    menuClose: document.getElementById('menu-close'),

    // Global Overlay & Toast
    overlay: document.getElementById('global-overlay'),
    overlayMessage: document.getElementById('overlay-message'),
    toastContainer: document.getElementById('toast-container')
  };

  /* ==========================================================================
   * Settings & Storage Helpers
   * ======================================================================== */
  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
    } catch {
      // ignore quota errors
    }
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.settings.theme || 'light');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', state.settings.theme === 'dark' ? '#0b1120' : '#4f46e5');
    }
  }

  /* ==========================================================================
   * IndexedDB Audio Cache
   * ======================================================================== */
  function openAudioDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetAudio(id) {
    try {
      const db = await openAudioDB();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(id);
        req.onsuccess = () => resolve(req.result ? req.result.blob : null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function idbPutAudio(id, blob) {
    try {
      const db = await openAudioDB();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put({ id, blob, updatedAt: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // ignore storage errors
    }
  }

  async function idbClearAudio() {
    state.audioUrlCache.forEach((url) => URL.revokeObjectURL(url));
    state.audioUrlCache.clear();
    try {
      const db = await openAudioDB();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // ignore
    }
  }

  /* ==========================================================================
   * API Client (CORS回避: Content-Type: text/plain;charset=utf-8)
   * ======================================================================== */
  async function apiCall(action, payload = {}) {
    if (state.settings.demoMode) {
      return demoApiCall(action, payload);
    }

    const url = (state.settings.apiUrl || '').trim();
    if (!url) {
      throw new Error('GASウェブアプリURLが未設定です。設定画面から入力してください。');
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      redirect: 'follow',
      body: JSON.stringify({
        action,
        passcode: state.settings.passcode || '',
        payload
      })
    });

    if (!res.ok) {
      throw new Error(`通信エラー（HTTP ${res.status}）`);
    }

    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('GASからの応答を解析できませんでした。デプロイ設定（アクセス権: 全員）を確認してください。');
    }

    if (!json.ok) {
      throw new Error(json.error || 'APIエラーが発生しました。');
    }
    return json.data;
  }

  /* ==========================================================================
   * Demo API Implementation (for instant UI testing)
   * ======================================================================== */
  async function demoApiCall(action, payload) {
    await new Promise((r) => setTimeout(r, 120));
    switch (action) {
      case 'listLessons':
        return demoStore.map((d) => ({ ...d.lesson }));

      case 'getLesson': {
        const found = demoStore.find((d) => d.lesson.lesson_id === payload.lesson_id);
        if (!found) throw new Error('教材が見つかりません');
        return {
          lesson: { ...found.lesson },
          segments: found.segments.map((s) => ({ ...s })),
          vocabularies: found.vocabularies.map((v) => ({ ...v }))
        };
      }

      case 'getAudio':
        return { mimeType: 'audio/wav', base64: createDemoToneWavBase64(18) };

      case 'saveLesson': {
        const l = payload.lesson || {};
        const existingIdx = demoStore.findIndex((d) => d.lesson.lesson_id === l.lesson_id);
        const lessonId = existingIdx >= 0
          ? l.lesson_id
          : `lsn_${String(demoStore.length + 1).padStart(4, '0')}`;
        const now = formatNowTokyo();
        const item = {
          lesson: {
            lesson_id: lessonId,
            title: l.title || '無題',
            category: l.category || '',
            source_ref: l.source_ref || '',
            duration_sec: l.duration_sec || 18,
            audio_file_id: l.audio_file_id || `demo_audio_${lessonId}`,
            explanation_md: l.explanation_md || '',
            practice_count: existingIdx >= 0 ? demoStore[existingIdx].lesson.practice_count : 0,
            created_at: existingIdx >= 0 ? demoStore[existingIdx].lesson.created_at : now,
            updated_at: now
          },
          segments: (payload.segments || []).map((s, idx) => ({
            ...s,
            lesson_id: lessonId,
            seq: idx + 1,
            segment_id: `${lessonId}_${String(idx + 1).padStart(3, '0')}`,
            start_sec: Number(s.start_sec || 0),
            end_sec: s.end_sec === '' || s.end_sec == null ? null : Number(s.end_sec)
          })),
          vocabularies: (payload.vocabularies || []).map((v, idx) => ({
            ...v,
            lesson_id: lessonId,
            seq: idx + 1,
            vocab_id: `${lessonId}_v${String(idx + 1).padStart(2, '0')}`
          }))
        };
        if (existingIdx >= 0) demoStore[existingIdx] = item;
        else demoStore.unshift(item);
        return { lesson_id: lessonId, audio_file_id: item.lesson.audio_file_id };
      }

      case 'updateTimestamps': {
        const found = demoStore.find((d) => d.lesson.lesson_id === payload.lesson_id);
        if (!found) throw new Error('教材が見つかりません');
        const map = new Map((payload.updates || []).map((u) => [u.segment_id, u]));
        let count = 0;
        found.segments.forEach((s) => {
          const u = map.get(s.segment_id);
          if (u) {
            s.start_sec = Number(u.start_sec || 0);
            s.end_sec = u.end_sec === '' || u.end_sec == null ? null : Number(u.end_sec);
            count++;
          }
        });
        return { updated_count: count };
      }

      case 'incrementPractice': {
        const found = demoStore.find((d) => d.lesson.lesson_id === payload.lesson_id);
        if (!found) throw new Error('教材が見つかりません');
        found.lesson.practice_count = Number(found.lesson.practice_count || 0) + 1;
        return { practice_count: found.lesson.practice_count };
      }

      case 'deleteLesson':
        demoStore = demoStore.filter((d) => d.lesson.lesson_id !== payload.lesson_id);
        return { deleted: true };

      case 'importLessons': {
        const items = payload.items || [];
        const ids = [];
        for (const it of items) {
          const res = await demoApiCall('saveLesson', it);
          ids.push(res.lesson_id);
        }
        return { imported_count: ids.length, lesson_ids: ids };
      }

      default:
        throw new Error('未対応のデモアクション');
    }
  }

  function createDemoToneWavBase64(durationSec) {
    const sampleRate = 8000;
    const numSamples = sampleRate * durationSec;
    const buffer = new ArrayBuffer(44 + numSamples);
    const view = new DataView(buffer);
    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples, true);

    // 4.5秒ごとにやさしいチャイム音を入れたデモ音声
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const inBeat = (t % 4.5) < 0.18;
      const val = inBeat ? Math.sin(2 * Math.PI * 523.25 * t) * 28 : 0;
      view.setUint8(44 + i, Math.max(0, Math.min(255, Math.round(128 + val))));
    }
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return btoa(binary);
  }

  /* ==========================================================================
   * UI Feedback Helpers (Toast / Overlay / Screen Switching)
   * ======================================================================== */
  function showToast(message, type = 'info', duration = 2600) {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    els.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, duration);
  }

  function showOverlay(message = '処理中...') {
    els.overlayMessage.textContent = message;
    els.overlay.classList.remove('hidden');
  }

  function hideOverlay() {
    els.overlay.classList.add('hidden');
  }

  function switchScreen(name) {
    state.activeScreen = name;
    Object.keys(screens).forEach((key) => {
      screens[key].classList.toggle('screen-active', key === name);
    });
    if (name === 'explanation') {
      updateMiniPlayerUI();
      updateExplanationActiveChunk();
    }
  }

  /* ==========================================================================
   * Audio Loading & Playback Engine (Blob URL + rAF High-Precision Sync)
   * ======================================================================== */
  function base64ToBlob(base64, mimeType = 'audio/mpeg') {
    const clean = base64.replace(/^data:[^;]+;base64,/, '');
    const binary = atob(clean);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }

  function applyPlaybackRate(rate) {
    const valid = SPEEDS.includes(Number(rate)) ? Number(rate) : 1;
    state.settings.playbackRate = valid;
    saveSettings();
    audio.playbackRate = valid;
    audio.preservesPitch = true;
    audio.webkitPreservesPitch = true;

    document.querySelectorAll('.speed-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.rate) === valid);
    });
  }

  async function loadAudioForLesson(lesson, forceRefresh = false) {
    const fileId = lesson && lesson.audio_file_id;
    const statusSpinner = els.audioStatusBar.querySelector('.spinner');
    if (!fileId) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      state.currentAudioFileId = null;
      state.audioReady = false;
      updatePlayButtonsUI();
      if (statusSpinner) statusSpinner.classList.add('hidden');
      els.audioStatusBar.classList.remove('hidden');
      els.audioStatusText.textContent = '音声未設定（右上の ⋯ →「教材を編集」からMP3を追加できます）';
      return;
    }
    if (statusSpinner) statusSpinner.classList.remove('hidden');

    // 同一音声が既にセット済みなら再取得しない
    if (!forceRefresh && state.currentAudioFileId === fileId && audio.src && state.audioReady) {
      els.audioStatusBar.classList.add('hidden');
      return;
    }

    state.audioReady = false;
    audio.pause();
    updatePlayButtonsUI();

    // 1. メモリキャッシュ確認
    if (!forceRefresh && state.audioUrlCache.has(fileId)) {
      attachAudioBlobUrl(fileId, state.audioUrlCache.get(fileId));
      return;
    }

    // 2. IndexedDBキャッシュ確認
    if (!forceRefresh && !state.settings.demoMode) {
      const cachedBlob = await idbGetAudio(fileId);
      if (cachedBlob) {
        const url = URL.createObjectURL(cachedBlob);
        state.audioUrlCache.set(fileId, url);
        attachAudioBlobUrl(fileId, url);
        return;
      }
    }

    // 3. GAS経由でBase64取得 → Blob URL生成
    els.audioStatusBar.classList.remove('hidden');
    els.audioStatusText.textContent = '音声データを取得中...';

    try {
      const res = await apiCall('getAudio', { audio_file_id: fileId });
      const blob = base64ToBlob(res.base64, res.mimeType || 'audio/mpeg');
      if (!state.settings.demoMode) {
        idbPutAudio(fileId, blob);
      }
      if (state.audioUrlCache.has(fileId)) {
        URL.revokeObjectURL(state.audioUrlCache.get(fileId));
      }
      const url = URL.createObjectURL(blob);
      state.audioUrlCache.set(fileId, url);
      attachAudioBlobUrl(fileId, url);
    } catch (err) {
      els.audioStatusText.textContent = `音声の読み込みに失敗: ${err.message}`;
      showToast(`音声取得エラー: ${err.message}`, 'error', 3600);
    }
  }

  function attachAudioBlobUrl(fileId, blobUrl) {
    state.currentAudioFileId = fileId;
    audio.src = blobUrl;
    audio.load();
    audio.playbackRate = state.settings.playbackRate;
    audio.preservesPitch = true;
    audio.webkitPreservesPitch = true;
    state.audioReady = true;
    els.audioStatusBar.classList.add('hidden');
  }

  async function safePlay() {
    if (!audio.src) {
      showToast('音声データが読み込まれていません。', 'error');
      return;
    }
    try {
      audio.preservesPitch = true;
      audio.webkitPreservesPitch = true;
      await audio.play();
      updatePlayButtonsUI();
      startSyncLoop();
    } catch (err) {
      showToast('再生を開始できませんでした。もう一度タップしてください。', 'error');
    }
  }

  function togglePlayPause() {
    if (audio.paused) {
      safePlay();
    } else {
      audio.pause();
      updatePlayButtonsUI();
    }
  }

  function rewindSeconds(sec = 3) {
    if (!audio.src) return;
    const next = Math.max(0, audio.currentTime - sec);
    audio.currentTime = next;
    syncUIWithTime(next, false);
  }

  function seekToSegment(index, autoPlay = true) {
    const seg = state.currentSegments[index];
    if (!seg) return;

    if (state.repeatChunk) {
      state.repeatIndex = index;
      updateRepeatUI();
    }

    // 非表示モード時：タップしたチャンクだけ一時的に確認可能にする
    if (state.settings.displayMode === 'hidden') {
      state.peekedIndex = index;
      updatePeekedChunkUI();
    }

    if (audio.src) {
      audio.currentTime = Math.max(0, Number(seg.start_sec || 0));
      syncUIWithTime(audio.currentTime, false);
      if (autoPlay) {
        safePlay();
      }
    } else if (autoPlay) {
      showToast('音声が未設定です。右上の ⋯ →「教材を編集」からMP3を追加してください。', 'info', 3200);
    }
  }

  function findActiveSegmentIndex(segments, time) {
    if (!segments || segments.length === 0) return -1;

    // 全チャンクが未同期（すべて start_sec === 0）の場合は先頭チャンクをハイライト
    const hasAnyTimestamp = segments.some((s, idx) => idx > 0 && Number(s.start_sec || 0) > 0);
    if (!hasAnyTimestamp) {
      return 0;
    }

    // 同期済み（seq=1 または start_sec > 0）チャンクのうち、現在時刻以下の最後のチャンクを選択
    let found = 0;
    for (let i = 0; i < segments.length; i++) {
      const start = Number(segments[i].start_sec || 0);
      if (i > 0 && start <= 0) continue; // 未打刻（0秒）のチャンクで上書きしない
      if (time + 0.04 >= start) {
        found = i;
      }
    }
    return found;
  }

  function estimateSegmentTimestamps(segments, durationSec) {
    if (!segments || segments.length === 0 || !isFinite(durationSec) || durationSec <= 0) {
      return segments;
    }
    const weights = segments.map((s) => Math.max(8, String(s.text_en || s.text_ja || '').length));
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    let cursor = 0.3;
    const usable = Math.max(1, durationSec - 0.6);
    return segments.map((s, i) => {
      const segDur = usable * (weights[i] / totalW);
      const start = round2(cursor);
      const end = i === segments.length - 1 ? round2(durationSec) : round2(cursor + segDur);
      cursor += segDur;
      return { ...s, start_sec: start, end_sec: end };
    });
  }

  function getSegmentEndSec(index) {
    const segments = state.currentSegments;
    const seg = segments[index];
    if (!seg) return audio.duration || 0;
    const start = Number(seg.start_sec || 0);
    if (seg.end_sec !== null && seg.end_sec !== '' && !isNaN(Number(seg.end_sec)) && Number(seg.end_sec) > start) {
      return Number(seg.end_sec);
    }
    if (index + 1 < segments.length) {
      const nextStart = Number(segments[index + 1].start_sec || 0);
      if (nextStart > start) return nextStart;
    }
    return isFinite(audio.duration) ? audio.duration : start + 5;
  }

  function startSyncLoop() {
    if (state.rafId) return;
    const tick = () => {
      if (!audio.paused) {
        const nowTime = audio.currentTime || 0;

        // 1チャンク リピート判定
        if (
          state.repeatChunk &&
          (state.activeScreen === 'shadowing' || state.activeScreen === 'explanation') &&
          state.currentSegments.length > 0
        ) {
          const targetIdx = state.repeatIndex >= 0
            ? state.repeatIndex
            : Math.max(0, state.activeSegmentIndex);
          const seg = state.currentSegments[targetIdx];
          if (seg) {
            const startSec = Number(seg.start_sec || 0);
            const endSec = getSegmentEndSec(targetIdx);
            if (endSec > startSec && nowTime >= endSec - 0.04) {
              audio.currentTime = startSec;
            }
          }
        }

        syncUIWithTime(audio.currentTime || 0, true);
        state.rafId = requestAnimationFrame(tick);
      } else {
        state.rafId = null;
      }
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function syncUIWithTime(currentTime, allowAutoScroll) {
    const dur = isFinite(audio.duration) ? audio.duration : (state.currentLesson?.duration_sec || 0);

    // 画面2：シークバー・時刻表示
    if (!state.isSeeking) {
      els.timeCurrent.textContent = formatTime(currentTime);
      els.timeDuration.textContent = formatTime(dur);
      els.seekBar.max = dur > 0 ? dur : 100;
      els.seekBar.value = dur > 0 ? Math.min(currentTime, dur) : 0;
    }

    // 画面3：ミニプレーヤー進捗
    if (dur > 0) {
      els.miniProgressFill.style.width = `${Math.min(100, (currentTime / dur) * 100)}%`;
    }

    // 画面4 Step 3：同期エディタ表示更新
    if (state.activeScreen === 'editor' && state.editor.step === 3) {
      els.syncTimeDisplay.textContent = formatTimeDec(currentTime);
      if (!state.isSeeking) {
        els.syncSeekBar.max = dur > 0 ? dur : 100;
        els.syncSeekBar.value = dur > 0 ? Math.min(currentTime, dur) : 0;
      }
      updateSyncPlayingRow(currentTime);
      return;
    }

    // アクティブチャンク判定
    const nextIdx = findActiveSegmentIndex(state.currentSegments, currentTime);
    if (nextIdx !== state.activeSegmentIndex) {
      state.activeSegmentIndex = nextIdx;
      updateActiveChunkHighlight(allowAutoScroll);
      if (state.activeScreen === 'explanation') {
        updateExplanationActiveChunk();
      }
    }
  }

  function updateActiveChunkHighlight(allowAutoScroll) {
    const cards = els.scriptList.querySelectorAll('.chunk-card');
    cards.forEach((card, idx) => {
      card.classList.toggle('active', idx === state.activeSegmentIndex);
    });

    if (
      allowAutoScroll &&
      state.activeScreen === 'shadowing' &&
      state.activeSegmentIndex >= 0
    ) {
      if (Date.now() > state.manualScrollUntil) {
        els.btnResumeAutoscroll.classList.add('hidden');
        scrollCardToCenter(els.scriptScroll, cards[state.activeSegmentIndex]);
      } else if (!audio.paused) {
        els.btnResumeAutoscroll.classList.remove('hidden');
      }
    }
  }

  function updateExplanationActiveChunk() {
    const cards = els.expSegmentsList.querySelectorAll('.exp-chunk-card');
    cards.forEach((card, idx) => {
      card.classList.toggle('active', idx === state.activeSegmentIndex);
    });
  }

  function scrollCardToCenter(container, cardEl) {
    if (!container || !cardEl) return;
    const containerRect = container.getBoundingClientRect();
    const cardRect = cardEl.getBoundingClientRect();
    const currentScrollTop = container.scrollTop;
    const offsetWithinContainer = cardRect.top - containerRect.top + currentScrollTop;
    const targetTop = Math.max(
      0,
      offsetWithinContainer - (container.clientHeight / 2) + (cardEl.offsetHeight / 2)
    );
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }

  function updatePlayButtonsUI() {
    const isPlaying = !audio.paused;
    els.iconPlay.classList.toggle('hidden', isPlaying);
    els.iconPause.classList.toggle('hidden', !isPlaying);
    els.btnMiniPlay.textContent = isPlaying ? '一時停止' : '再生';
    els.btnSyncPlay.textContent = isPlaying ? '⏸ 一時停止' : '▶ 再生';
    if (!isPlaying) {
      els.btnResumeAutoscroll.classList.add('hidden');
    }
  }

  function updateMiniPlayerUI() {
    updatePlayButtonsUI();
    const dur = isFinite(audio.duration) ? audio.duration : 0;
    const pct = dur > 0 ? Math.min(100, (audio.currentTime / dur) * 100) : 0;
    els.miniProgressFill.style.width = `${pct}%`;
  }

  function updateRepeatUI() {
    els.btnRepeatChunk.classList.toggle('active', state.repeatChunk);
    els.btnRepeatChunk.setAttribute('aria-pressed', String(state.repeatChunk));
    els.repeatIndicator.classList.toggle('hidden', !state.repeatChunk);

    const cards = els.scriptList.querySelectorAll('.chunk-card');
    cards.forEach((card, idx) => {
      card.classList.toggle('loop-locked', state.repeatChunk && idx === state.repeatIndex);
    });
  }

  function applyDisplayMode(mode) {
    if (!['en', 'en_ja', 'hidden'].includes(mode)) mode = 'en_ja';
    state.settings.displayMode = mode;
    saveSettings();

    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    els.scriptList.classList.toggle('mode-hidden', mode === 'hidden');
    els.scriptList.querySelectorAll('.chunk-ja').forEach((jaEl) => {
      jaEl.classList.toggle('hidden', mode === 'en');
    });

    if (mode !== 'hidden') {
      state.peekedIndex = -1;
    }
    updatePeekedChunkUI();
  }

  function updatePeekedChunkUI() {
    const cards = els.scriptList.querySelectorAll('.chunk-card');
    cards.forEach((card, idx) => {
      card.classList.toggle('peeked', state.settings.displayMode === 'hidden' && idx === state.peekedIndex);
    });
  }

  /* ==========================================================================
   * Screen 1: Home / Lesson List
   * ======================================================================== */
  async function loadLessons() {
    els.demoBadge.classList.toggle('hidden', !state.settings.demoMode);
    els.homeEmpty.classList.add('hidden');

    if (!state.settings.demoMode && !state.settings.apiUrl) {
      state.lessons = [];
      els.lessonList.innerHTML = '';
      els.categoryBar.classList.add('hidden');
      els.homeEmptyTitle.textContent = '初期設定が必要です';
      els.homeEmptyDesc.textContent = 'GASウェブアプリURLとパスコードを設定してください。まずはデモ教材で画面を試すこともできます。';
      els.btnEmptySettings.classList.remove('hidden');
      els.btnEmptyDemo.classList.remove('hidden');
      els.homeEmpty.classList.remove('hidden');
      return;
    }

    els.homeLoading.classList.remove('hidden');
    els.lessonList.innerHTML = '';

    try {
      const list = await apiCall('listLessons');
      state.lessons = Array.isArray(list) ? list : [];
      renderCategoryFilter();
      renderLessonList();
    } catch (err) {
      els.homeEmptyTitle.textContent = '教材を読み込めませんでした';
      els.homeEmptyDesc.textContent = err.message;
      els.btnEmptySettings.classList.remove('hidden');
      els.btnEmptyDemo.classList.remove('hidden');
      els.homeEmpty.classList.remove('hidden');
      showToast(err.message, 'error', 3600);
    } finally {
      els.homeLoading.classList.add('hidden');
    }
  }

  function renderCategoryFilter() {
    const cats = Array.from(
      new Set(state.lessons.map((l) => (l.category || '').trim()).filter(Boolean))
    );
    if (cats.length <= 1) {
      state.selectedCategory = 'ALL';
      els.categoryBar.classList.add('hidden');
      return;
    }
    if (state.selectedCategory !== 'ALL' && !cats.includes(state.selectedCategory)) {
      state.selectedCategory = 'ALL';
    }

    els.categoryBar.classList.remove('hidden');
    els.categoryBar.innerHTML = ['ALL', ...cats]
      .map((cat) => {
        const label = cat === 'ALL' ? 'すべて' : cat;
        const active = state.selectedCategory === cat ? 'active' : '';
        return `<button type="button" class="cat-chip ${active}" data-cat="${escapeAttr(cat)}">${escapeHtml(label)}</button>`;
      })
      .join('');

    els.categoryBar.querySelectorAll('.cat-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedCategory = btn.dataset.cat;
        renderCategoryFilter();
        renderLessonList();
      });
    });
  }

  function renderLessonList() {
    const filtered = state.selectedCategory === 'ALL'
      ? state.lessons
      : state.lessons.filter((l) => (l.category || '').trim() === state.selectedCategory);

    if (filtered.length === 0) {
      els.lessonList.innerHTML = '';
      els.homeEmptyTitle.textContent = '教材がまだ登録されていません';
      els.homeEmptyDesc.textContent = '右上の「＋ 教材追加」ボタンから最初のシャドーイング教材を登録しましょう。';
      els.btnEmptySettings.classList.add('hidden');
      els.btnEmptyDemo.classList.toggle('hidden', state.settings.demoMode);
      els.homeEmpty.classList.remove('hidden');
      return;
    }

    els.homeEmpty.classList.add('hidden');
    els.lessonList.innerHTML = filtered
      .map((l) => {
        const durText = l.duration_sec ? formatTime(l.duration_sec) : '--:--';
        const catBadge = l.category
          ? `<span class="badge badge-primary">${escapeHtml(l.category)}</span>`
          : '';
        const refBadge = l.source_ref
          ? `<span class="badge badge-neutral">${escapeHtml(l.source_ref)}</span>`
          : '';
        const noAudioBadge = !l.audio_file_id
          ? `<span class="badge badge-warn">音声未設定</span>`
          : '';
        return `
          <button type="button" class="lesson-card" data-id="${escapeAttr(l.lesson_id)}">
            <div class="lesson-card-top">
              <h3 class="lesson-card-title">${escapeHtml(l.title)}</h3>
              ${catBadge}
            </div>
            <div class="lesson-card-meta">
              <span class="meta-stat">⏱ ${durText}</span>
              <span class="meta-stat">🔥 練習 ${Number(l.practice_count || 0)}回</span>
              ${refBadge}
              ${noAudioBadge}
            </div>
          </button>
        `;
      })
      .join('');

    els.lessonList.querySelectorAll('.lesson-card').forEach((card) => {
      card.addEventListener('click', () => openLesson(card.dataset.id));
    });
  }

  /* ==========================================================================
   * Screen 2 & 3: Open Lesson, Shadowing & Explanation
   * ======================================================================== */
  function getVisibleLessons() {
    return state.selectedCategory === 'ALL'
      ? state.lessons
      : state.lessons.filter((l) => (l.category || '').trim() === state.selectedCategory);
  }

  function getNextPlayableLesson(currentLessonId) {
    const list = getVisibleLessons();
    if (!list || list.length <= 1) return null;
    const curIdx = list.findIndex((l) => l.lesson_id === currentLessonId);
    if (curIdx === -1) return null;

    // 現在位置の次から循環検索し、音声設定済みの次の教材を返す（未設定教材はスキップ）
    for (let offset = 1; offset < list.length; offset++) {
      const candidate = list[(curIdx + offset) % list.length];
      if (candidate && candidate.audio_file_id) {
        return candidate;
      }
    }
    return null;
  }

  async function prefetchNextLesson() {
    if (state.settings.autoPlayNext === false || !state.currentLesson) return;
    const next = getNextPlayableLesson(state.currentLesson.lesson_id);
    if (!next) return;

    try {
      // 1. 次教材メタデータ先読み
      if (!state.prefetchedLessons.has(next.lesson_id)) {
        const data = await apiCall('getLesson', { lesson_id: next.lesson_id });
        state.prefetchedLessons.set(next.lesson_id, data);
      }

      // 2. 次教材MP3先読み（メモリ＋IndexedDB）
      const fileId = next.audio_file_id;
      if (fileId && !state.audioUrlCache.has(fileId)) {
        if (!state.settings.demoMode) {
          const cachedBlob = await idbGetAudio(fileId);
          if (cachedBlob) {
            state.audioUrlCache.set(fileId, URL.createObjectURL(cachedBlob));
            return;
          }
        }
        const res = await apiCall('getAudio', { audio_file_id: fileId });
        const blob = base64ToBlob(res.base64, res.mimeType || 'audio/mpeg');
        if (!state.settings.demoMode) {
          idbPutAudio(fileId, blob);
        }
        if (!state.audioUrlCache.has(fileId)) {
          state.audioUrlCache.set(fileId, URL.createObjectURL(blob));
        }
      }
    } catch {
      // 先読み失敗は無視（実際の遷移時に通常取得する）
    }
  }

  async function openLesson(lessonId, options = {}) {
    const { autoPlay = false, targetScreen = 'shadowing' } = options;
    const cachedData = state.prefetchedLessons.get(lessonId);

    if (!cachedData) {
      showOverlay('教材を読み込み中...');
    }

    try {
      const data = cachedData || await apiCall('getLesson', { lesson_id: lessonId });
      state.prefetchedLessons.delete(lessonId);

      state.currentLesson = data.lesson;
      state.currentSegments = (data.segments || []).sort((a, b) => a.seq - b.seq);
      state.currentVocabs = (data.vocabularies || []).sort((a, b) => a.seq - b.seq);
      state.activeSegmentIndex = -1;
      state.repeatChunk = false;
      state.repeatIndex = -1;
      state.peekedIndex = -1;
      state.practiceCountedForId = null;

      renderShadowingScreen();
      renderExplanationScreen();
      switchScreen(targetScreen === 'explanation' ? 'explanation' : 'shadowing');
      hideOverlay();

      // 音声読み込み（先読み済みなら即座にBlob URLを適用）
      await loadAudioForLesson(state.currentLesson, false);

      if (autoPlay && state.audioReady) {
        await safePlay();
      }

      // 次の教材をバックグラウンドで先読み（連続再生をシームレスに）
      prefetchNextLesson();
    } catch (err) {
      hideOverlay();
      showToast(`読み込み失敗: ${err.message}`, 'error', 3600);
    }
  }

  function buildSpeakerColorMap(segments) {
    const map = new Map();
    let idx = 0;
    segments.forEach((s) => {
      const key = `${s.speaker || ''}|${s.speaker_name || ''}`.trim() || 'default';
      if (!map.has(key)) {
        map.set(key, idx % 4);
        idx++;
      }
    });
    return map;
  }

  function renderShadowingScreen() {
    const l = state.currentLesson;
    els.shadowTitle.textContent = l.title;
    const metaParts = [];
    if (l.category) metaParts.push(l.category);
    metaParts.push(`練習 ${Number(l.practice_count || 0)}回`);
    if (l.source_ref) metaParts.push(l.source_ref);
    els.shadowMeta.textContent = metaParts.join(' ・ ');

    const colorMap = buildSpeakerColorMap(state.currentSegments);
    let prevSpeakerKey = '';

    if (state.currentSegments.length === 0) {
      els.scriptList.innerHTML = `
        <div class="state-box">
          <p class="muted">スクリプトがまだ登録されていません。右上のメニューから「教材を編集」してください。</p>
        </div>
      `;
    } else {
      els.scriptList.innerHTML = state.currentSegments
        .map((seg, idx) => {
          const spkKey = `${seg.speaker || ''}|${seg.speaker_name || ''}`.trim() || 'default';
          const colorIdx = colorMap.get(spkKey) || 0;
          const speakerChanged = spkKey !== prevSpeakerKey;
          prevSpeakerKey = spkKey;

          const spkLabel = [seg.speaker, seg.speaker_name].filter(Boolean).join(' · ');
          const headerHtml = (speakerChanged && spkLabel)
            ? `<div class="chunk-header">
                 <span class="speaker-tag">${escapeHtml(spkLabel)}</span>
                 <span class="chunk-time">${formatTime(seg.start_sec)}</span>
               </div>`
            : `<div class="chunk-header">
                 <span class="chunk-time">${formatTime(seg.start_sec)}</span>
               </div>`;

          const noteDot = seg.note
            ? `<span class="chunk-note-dot">💡 解説あり</span>`
            : '';

          return `
            <article class="chunk-card spk-${colorIdx}" data-idx="${idx}">
              ${headerHtml}
              <p class="chunk-en">${escapeHtml(seg.text_en)}</p>
              ${seg.text_ja ? `<p class="chunk-ja">${escapeHtml(seg.text_ja)}</p>` : ''}
              ${noteDot}
            </article>
          `;
        })
        .join('');

      els.scriptList.querySelectorAll('.chunk-card').forEach((card) => {
        card.addEventListener('click', () => {
          const idx = Number(card.dataset.idx);
          seekToSegment(idx, true);
        });
      });
    }

    els.scriptScroll.scrollTop = 0;
    applyDisplayMode(state.settings.displayMode);
    applyPlaybackRate(state.settings.playbackRate);
    updateRepeatUI();
    updatePlayButtonsUI();
    els.timeCurrent.textContent = '0:00';
    els.timeDuration.textContent = formatTime(l.duration_sec || 0);
    els.seekBar.value = 0;
  }

  function renderExplanationScreen() {
    const l = state.currentLesson;
    els.expTitle.textContent = l.title;

    const colorMap = buildSpeakerColorMap(state.currentSegments);

    // 1. チャンク対訳＆ピンポイント解説
    els.expSegmentsList.innerHTML = state.currentSegments
      .map((seg, idx) => {
        const spkKey = `${seg.speaker || ''}|${seg.speaker_name || ''}`.trim() || 'default';
        const colorIdx = colorMap.get(spkKey) || 0;
        const spkLabel = [seg.speaker, seg.speaker_name].filter(Boolean).join(' · ');
        return `
          <article class="exp-chunk-card spk-${colorIdx}" data-idx="${idx}">
            <div class="chunk-header">
              ${spkLabel ? `<span class="speaker-tag">${escapeHtml(spkLabel)}</span>` : ''}
              <span class="chunk-time">▶ ${formatTime(seg.start_sec)}</span>
            </div>
            <p class="chunk-en">${escapeHtml(seg.text_en)}</p>
            ${seg.text_ja ? `<p class="chunk-ja">${escapeHtml(seg.text_ja)}</p>` : ''}
            ${seg.note ? `<div class="exp-note-box"><strong>Point:</strong>${escapeHtml(seg.note)}</div>` : ''}
          </article>
        `;
      })
      .join('');

    els.expSegmentsList.querySelectorAll('.exp-chunk-card').forEach((card) => {
      card.addEventListener('click', () => {
        const idx = Number(card.dataset.idx);
        seekToSegment(idx, true);
      });
    });

    // 2. 重要語句・表現
    if (state.currentVocabs.length === 0) {
      els.expVocabList.innerHTML = '<p class="muted small-text">重要語句は登録されていません。</p>';
    } else {
      els.expVocabList.innerHTML = state.currentVocabs
        .map((v) => `
          <div class="vocab-card">
            <div class="vocab-top">
              <span class="vocab-term">${escapeHtml(v.term)}</span>
              ${v.pos ? `<span class="badge badge-primary">${escapeHtml(v.pos)}</span>` : ''}
            </div>
            <div class="vocab-meaning">${escapeHtml(v.meaning)}</div>
          </div>
        `)
        .join('');
    }

    // 3. 全体解説（explanation_md がある場合のみ表示）
    const md = (l.explanation_md || '').trim();
    if (md) {
      els.expMdSection.classList.remove('hidden');
      els.expMdContent.innerHTML = renderSimpleMarkdown(md);
    } else {
      els.expMdSection.classList.add('hidden');
      els.expMdContent.innerHTML = '';
    }
  }

  async function incrementPracticeCount(showFeedback = false) {
    if (!state.currentLesson) return;
    try {
      const res = await apiCall('incrementPractice', { lesson_id: state.currentLesson.lesson_id });
      const count = Number(res.practice_count || 0);
      state.currentLesson.practice_count = count;
      const inList = state.lessons.find((x) => x.lesson_id === state.currentLesson.lesson_id);
      if (inList) inList.practice_count = count;
      renderShadowingMeta();
      if (showFeedback) {
        showToast(`練習回数を ${count}回 に更新しました`, 'success');
      }
    } catch (err) {
      if (showFeedback) showToast(`更新失敗: ${err.message}`, 'error');
    }
  }

  function renderShadowingMeta() {
    if (!state.currentLesson) return;
    const l = state.currentLesson;
    const metaParts = [];
    if (l.category) metaParts.push(l.category);
    metaParts.push(`練習 ${Number(l.practice_count || 0)}回`);
    if (l.source_ref) metaParts.push(l.source_ref);
    els.shadowMeta.textContent = metaParts.join(' ・ ');
  }

  /* ==========================================================================
   * Screen 4: 3-Step Lesson Editor & "Ima Koko!" Sync Editor
   * ======================================================================== */
  function openNewLessonEditor() {
    audio.pause();
    updatePlayButtonsUI();

    clearEditorLocalBlob();
    state.editor = {
      mode: 'create',
      step: 1,
      lessonId: '',
      audioFileId: '',
      audioFile: null,
      audioLocalBlobUrl: null,
      durationSec: null,
      segments: [createEmptySegment()],
      vocabs: [],
      syncCursor: 0,
      syncSpeed: 1,
      returnTo: 'home'
    };

    els.editorHeaderTitle.textContent = '教材を追加';
    els.edTitle.value = '';
    els.edCategory.value = '';
    els.edSourceRef.value = '';
    els.edExplanation.value = '';
    els.edAudioFile.value = '';
    els.edAudioFileId.value = '';
    els.edAudioReq.classList.add('hidden');
    els.edAudioLabel.textContent = 'MP3ファイルを選択（任意・あとから追加可）';
    els.edAudioMeta.textContent = '選択するとGoogleドライブ指定フォルダへ自動保存されます';
    els.bulkEn.value = '';
    els.bulkJa.value = '';
    els.bulkVocab.value = '';

    renderEditorSegments();
    renderEditorVocabs();
    setEditorStep(1);
    switchScreen('editor');
  }

  function openEditLessonEditor(initialStep = 1) {
    if (!state.currentLesson) return;
    audio.pause();
    updatePlayButtonsUI();

    clearEditorLocalBlob();
    const l = state.currentLesson;
    state.editor = {
      mode: 'edit',
      step: initialStep,
      lessonId: l.lesson_id,
      audioFileId: l.audio_file_id || '',
      audioFile: null,
      audioLocalBlobUrl: null,
      durationSec: l.duration_sec || null,
      segments: state.currentSegments.length > 0
        ? state.currentSegments.map((s) => ({ ...s }))
        : [createEmptySegment()],
      vocabs: state.currentVocabs.map((v) => ({ ...v })),
      syncCursor: 0,
      syncSpeed: 1,
      returnTo: 'shadowing'
    };

    els.editorHeaderTitle.textContent = initialStep === 3 ? 'タイムスタンプ同期' : '教材を編集';
    els.edTitle.value = l.title || '';
    els.edCategory.value = l.category || '';
    els.edSourceRef.value = l.source_ref || '';
    els.edExplanation.value = l.explanation_md || '';
    els.edAudioFile.value = '';
    els.edAudioFileId.value = l.audio_file_id || '';
    els.edAudioReq.classList.add('hidden');
    els.edAudioLabel.textContent = 'MP3を差し替える場合のみ選択';
    els.edAudioMeta.textContent = l.audio_file_id
      ? `現在の音声ID: ${l.audio_file_id}`
      : '音声未設定';
    els.bulkEn.value = '';
    els.bulkJa.value = '';
    els.bulkVocab.value = '';

    renderEditorSegments();
    renderEditorVocabs();
    setEditorStep(initialStep);
    switchScreen('editor');

    if (initialStep === 3) {
      prepareSyncEditorAudio();
    }
  }

  function clearEditorLocalBlob() {
    if (state.editor.audioLocalBlobUrl) {
      if (audio.src === state.editor.audioLocalBlobUrl) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
      URL.revokeObjectURL(state.editor.audioLocalBlobUrl);
      state.editor.audioLocalBlobUrl = null;
    }
  }

  function createEmptySegment() {
    return {
      segment_id: '',
      speaker: '',
      speaker_name: '',
      start_sec: 0,
      end_sec: '',
      text_en: '',
      text_ja: '',
      note: ''
    };
  }

  function setEditorStep(step) {
    state.editor.step = step;
    els.editorHeaderSub.textContent = `Step ${step} / 3`;
    els.step1Pane.classList.toggle('hidden', step !== 1);
    els.step2Pane.classList.toggle('hidden', step !== 2);
    els.step3Pane.classList.toggle('hidden', step !== 3);

    document.querySelectorAll('.step-tab').forEach((tab) => {
      tab.classList.toggle('active', Number(tab.dataset.step) === step);
    });

    if (step === 3) {
      renderSyncSegmentsList();
      updateSyncNextPreview();
      prepareSyncEditorAudio();
    } else {
      audio.pause();
      updatePlayButtonsUI();
    }
  }

  function renderEditorSegments() {
    els.edSegmentsList.innerHTML = state.editor.segments
      .map((seg, idx) => `
        <div class="ed-item-card" data-idx="${idx}">
          <div class="ed-item-head">
            <span class="ed-item-seq">#${idx + 1}</span>
            <div class="ed-item-tools">
              <button type="button" class="tiny-btn" data-act="up" ${idx === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="tiny-btn" data-act="down" ${idx === state.editor.segments.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="tiny-btn danger" data-act="del">削除</button>
            </div>
          </div>
          <div class="ed-speaker-grid">
            <input type="text" data-field="speaker" placeholder="F / M" value="${escapeAttr(seg.speaker || '')}">
            <input type="text" data-field="speaker_name" placeholder="話者名（例: HR Staff）" value="${escapeAttr(seg.speaker_name || '')}">
          </div>
          <div class="field">
            <textarea rows="2" data-field="text_en" placeholder="英語スクリプト（必須）">${escapeHtml(seg.text_en || '')}</textarea>
          </div>
          <div class="field">
            <textarea rows="2" data-field="text_ja" placeholder="日本語訳（任意）">${escapeHtml(seg.text_ja || '')}</textarea>
          </div>
          <div class="field">
            <input type="text" data-field="note" placeholder="ピンポイント解説（音声変化・文法など）" value="${escapeAttr(seg.note || '')}">
          </div>
        </div>
      `)
      .join('');

    els.edSegmentsList.querySelectorAll('.ed-item-card').forEach((card) => {
      const idx = Number(card.dataset.idx);
      card.querySelectorAll('[data-field]').forEach((input) => {
        input.addEventListener('input', () => {
          state.editor.segments[idx][input.dataset.field] = input.value;
        });
      });
      card.querySelectorAll('[data-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const act = btn.dataset.act;
          const arr = state.editor.segments;
          if (act === 'up' && idx > 0) {
            [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
            renderEditorSegments();
          } else if (act === 'down' && idx < arr.length - 1) {
            [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
            renderEditorSegments();
          } else if (act === 'del') {
            arr.splice(idx, 1);
            if (arr.length === 0) arr.push(createEmptySegment());
            renderEditorSegments();
          }
        });
      });
    });
  }

  function renderEditorVocabs() {
    if (state.editor.vocabs.length === 0) {
      els.edVocabsList.innerHTML = '<p class="muted small-text">語句は0件でも登録できます。</p>';
      return;
    }

    els.edVocabsList.innerHTML = state.editor.vocabs
      .map((v, idx) => `
        <div class="ed-item-card" data-idx="${idx}">
          <div class="ed-item-head">
            <span class="ed-item-seq">語句 #${idx + 1}</span>
            <button type="button" class="tiny-btn danger" data-act="del">削除</button>
          </div>
          <div class="ed-vocab-grid">
            <input type="text" data-field="term" placeholder="単語・熟語（例: inventory audit）" value="${escapeAttr(v.term || '')}">
            <input type="text" data-field="pos" placeholder="品詞" value="${escapeAttr(v.pos || '')}">
          </div>
          <div class="field">
            <input type="text" data-field="meaning" placeholder="日本語の意味" value="${escapeAttr(v.meaning || '')}">
          </div>
        </div>
      `)
      .join('');

    els.edVocabsList.querySelectorAll('.ed-item-card').forEach((card) => {
      const idx = Number(card.dataset.idx);
      card.querySelectorAll('[data-field]').forEach((input) => {
        input.addEventListener('input', () => {
          state.editor.vocabs[idx][input.dataset.field] = input.value;
        });
      });
      card.querySelector('[data-act="del"]').addEventListener('click', () => {
        state.editor.vocabs.splice(idx, 1);
        renderEditorVocabs();
      });
    });
  }

  function parseBulkScript(enRaw, jaRaw) {
    const enLines = enRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const jaLines = jaRaw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

    let lastSpeaker = '';
    let lastSpeakerName = '';

    return enLines.map((line, i) => {
      let speaker = lastSpeaker;
      let speakerName = lastSpeakerName;
      let textEn = line;

      // 例: "F (HR Staff): Hello..." または "M: Hello..." または "David: Hello..."
      const mFull = line.match(/^([A-Za-z0-9]{1,3})\s*\(([^)]+)\)\s*[:：]\s*(.+)$/);
      const mShort = !mFull ? line.match(/^([A-Za-z0-9]{1,3})\s*[:：]\s*(.+)$/) : null;
      const mNamed = !mFull && !mShort ? line.match(/^([A-Za-z][A-Za-z .'-]{1,22})\s*[:：]\s*(.+)$/) : null;

      if (mFull) {
        speaker = mFull[1].trim();
        speakerName = mFull[2].trim();
        textEn = mFull[3].trim();
      } else if (mShort) {
        speaker = mShort[1].trim();
        speakerName = '';
        textEn = mShort[2].trim();
      } else if (mNamed) {
        speaker = '';
        speakerName = mNamed[1].trim();
        textEn = mNamed[2].trim();
      }

      lastSpeaker = speaker;
      lastSpeakerName = speakerName;

      return {
        segment_id: '',
        speaker,
        speaker_name: speakerName,
        start_sec: 0,
        end_sec: '',
        text_en: textEn,
        text_ja: jaLines[i] || '',
        note: ''
      };
    });
  }

  function parseBulkVocab(raw) {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.includes('|')
          ? line.split('|').map((p) => p.trim())
          : line.split('\t').map((p) => p.trim());
        if (parts.length >= 3) {
          return { term: parts[0], pos: parts[1], meaning: parts.slice(2).join(' ') };
        }
        if (parts.length === 2) {
          return { term: parts[0], pos: '', meaning: parts[1] };
        }
        return null;
      })
      .filter((v) => v && v.term && v.meaning);
  }

  function validateStep1() {
    const title = els.edTitle.value.trim();
    if (!title) {
      showToast('タイトルを入力してください。', 'error');
      els.edTitle.focus();
      return false;
    }
    return true;
  }

  async function saveEditorLesson(goToSync) {
    if (!validateStep1()) {
      setEditorStep(1);
      return;
    }

    const validSegments = state.editor.segments.filter(
      (s) => (s.text_en || '').trim() !== '' || (s.text_ja || '').trim() !== ''
    );
    if (validSegments.length === 0) {
      showToast('英語スクリプトを1件以上入力してください。', 'error');
      setEditorStep(2);
      return;
    }

    showOverlay(state.editor.audioFile ? '音声と教材を保存中...' : '教材を保存中...');
    try {
      let audioBase64 = '';
      let audioFilename = '';
      if (state.editor.audioFile) {
        audioBase64 = await readFileAsBase64(state.editor.audioFile);
        audioFilename = state.editor.audioFile.name;
      }

      let preparedSegments = validSegments.map((s, idx) => ({
        seq: idx + 1,
        speaker: (s.speaker || '').trim(),
        speaker_name: (s.speaker_name || '').trim(),
        start_sec: Number(s.start_sec || 0),
        end_sec: s.end_sec === '' || s.end_sec == null ? '' : Number(s.end_sec),
        text_en: (s.text_en || '').trim(),
        text_ja: (s.text_ja || '').trim(),
        note: (s.note || '').trim()
      }));

      // MP3を新規追加した際、全チャンクが未同期（0秒）なら文字数比で仮タイムスタンプを自動設定
      const allZero = preparedSegments.every((s, idx) => idx === 0 ? s.start_sec === 0 && !s.end_sec : s.start_sec === 0);
      if (state.editor.audioFile && state.editor.durationSec > 0 && allZero) {
        preparedSegments = estimateSegmentTimestamps(preparedSegments, state.editor.durationSec);
      }

      const payload = {
        lesson: {
          lesson_id: state.editor.lessonId || '',
          title: els.edTitle.value.trim(),
          category: els.edCategory.value.trim(),
          source_ref: els.edSourceRef.value.trim(),
          duration_sec: state.editor.durationSec,
          audio_file_id: els.edAudioFileId.value.trim() || state.editor.audioFileId || '',
          explanation_md: els.edExplanation.value
        },
        segments: preparedSegments,
        vocabularies: state.editor.vocabs
          .filter((v) => (v.term || '').trim() && (v.meaning || '').trim())
          .map((v, idx) => ({
            seq: idx + 1,
            term: v.term.trim(),
            pos: (v.pos || '').trim(),
            meaning: v.meaning.trim()
          }))
      };

      if (audioBase64) {
        payload.audio_base64 = audioBase64;
        payload.audio_filename = audioFilename;
      }

      const saved = await apiCall('saveLesson', payload);
      state.editor.lessonId = saved.lesson_id;
      state.editor.audioFileId = saved.audio_file_id || payload.lesson.audio_file_id;
      state.editor.mode = 'edit';
      els.edAudioFileId.value = state.editor.audioFileId;

      // ローカルに選択したMP3があればそのままメモリキャッシュへ登録して再DLを回避
      if (state.editor.audioFile && state.editor.audioFileId) {
        const blobUrl = URL.createObjectURL(state.editor.audioFile);
        state.audioUrlCache.set(state.editor.audioFileId, blobUrl);
        if (!state.settings.demoMode) {
          idbPutAudio(state.editor.audioFileId, state.editor.audioFile);
        }
        state.editor.audioFile = null;
      }

      // 保存後の正式な segment_id 一覧を取得
      state.prefetchedLessons.delete(saved.lesson_id);
      const fresh = await apiCall('getLesson', { lesson_id: saved.lesson_id });
      state.currentLesson = fresh.lesson;
      state.currentSegments = (fresh.segments || []).sort((a, b) => a.seq - b.seq);
      state.currentVocabs = (fresh.vocabularies || []).sort((a, b) => a.seq - b.seq);
      state.editor.segments = state.currentSegments.map((s) => ({ ...s }));
      state.editor.vocabs = state.currentVocabs.map((v) => ({ ...v }));
      state.editor.syncCursor = 0;

      hideOverlay();
      showToast('教材を保存しました！', 'success');

      if (goToSync) {
        setEditorStep(3);
      } else {
        await loadLessons();
        if (state.editor.returnTo === 'shadowing') {
          renderShadowingScreen();
          renderExplanationScreen();
          switchScreen('shadowing');
          loadAudioForLesson(state.currentLesson, false);
        } else {
          switchScreen('home');
        }
      }
    } catch (err) {
      hideOverlay();
      showToast(`保存エラー: ${err.message}`, 'error', 4000);
    }
  }

  /* ==========================================================================
   * Step 3: "Ima Koko!" Timestamp Sync Editor
   * ======================================================================== */
  async function prepareSyncEditorAudio() {
    audio.pause();
    updatePlayButtonsUI();

    if (state.editor.audioLocalBlobUrl) {
      audio.src = state.editor.audioLocalBlobUrl;
      audio.load();
      state.currentAudioFileId = state.editor.audioFileId || null;
      state.audioReady = true;
    } else if (state.editor.audioFileId) {
      await loadAudioForLesson({ audio_file_id: state.editor.audioFileId }, false);
    }
    audio.playbackRate = state.editor.syncSpeed;
    audio.preservesPitch = true;
    audio.webkitPreservesPitch = true;
    els.btnSyncSpeed.textContent = `${state.editor.syncSpeed}x`;
  }

  function renderSyncSegmentsList() {
    const segs = state.editor.segments;
    if (segs.length === 0) {
      els.syncSegmentsList.innerHTML = '<p class="muted">先に Step 2 でスクリプトを入力してください。</p>';
      return;
    }

    els.syncSegmentsList.innerHTML = segs
      .map((seg, idx) => {
        const isCursor = idx === state.editor.syncCursor;
        const startVal = seg.start_sec !== '' && seg.start_sec != null ? Number(seg.start_sec) : 0;
        const endVal = seg.end_sec !== '' && seg.end_sec != null ? Number(seg.end_sec) : '';
        return `
          <div class="sync-row ${isCursor ? 'cursor' : ''}" data-idx="${idx}">
            <div class="sync-row-top">
              <p class="sync-row-text">
                <span class="sync-row-seq">#${idx + 1}</span>
                ${escapeHtml(seg.text_en || seg.text_ja || '(空)')}
              </p>
              <button type="button" class="tiny-btn" data-act="preview" title="この行から試聴">▶</button>
            </div>
            <div class="sync-controls-grid">
              <div class="sync-num-group">
                <span>開始</span>
                <button type="button" class="nudge-btn" data-field="start_sec" data-delta="-0.1">-</button>
                <input type="number" step="0.05" min="0" class="sync-num-input" data-field="start_sec" value="${startVal}">
                <button type="button" class="nudge-btn" data-field="start_sec" data-delta="0.1">+</button>
              </div>
              <div class="sync-num-group">
                <span>終了</span>
                <button type="button" class="nudge-btn" data-field="end_sec" data-delta="-0.1">-</button>
                <input type="number" step="0.05" min="0" class="sync-num-input" data-field="end_sec" placeholder="--" value="${endVal}">
                <button type="button" class="nudge-btn" data-field="end_sec" data-delta="0.1">+</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    els.syncSegmentsList.querySelectorAll('.sync-row').forEach((row) => {
      const idx = Number(row.dataset.idx);

      // 行のテキスト部分をタップすると打刻カーソルを移動
      row.querySelector('.sync-row-text').addEventListener('click', () => {
        state.editor.syncCursor = idx;
        updateSyncCursorClasses();
        updateSyncNextPreview();
      });

      // 試聴ボタン
      row.querySelector('[data-act="preview"]').addEventListener('click', (e) => {
        e.stopPropagation();
        const t = Number(state.editor.segments[idx].start_sec || 0);
        if (audio.src) {
          audio.currentTime = Math.max(0, t);
          safePlay();
        }
      });

      // ±0.1秒 微調整ボタン
      row.querySelectorAll('.nudge-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const field = btn.dataset.field;
          const delta = Number(btn.dataset.delta);
          const input = row.querySelector(`input[data-field="${field}"]`);
          const cur = input.value === '' ? 0 : Number(input.value);
          const next = Math.max(0, round2(cur + delta));
          input.value = next;
          state.editor.segments[idx][field] = next;
        });
      });

      // 直接数値入力
      row.querySelectorAll('.sync-num-input').forEach((input) => {
        input.addEventListener('input', () => {
          const field = input.dataset.field;
          state.editor.segments[idx][field] = input.value === '' ? '' : round2(Number(input.value));
        });
      });
    });
  }

  function updateSyncCursorClasses() {
    const rows = els.syncSegmentsList.querySelectorAll('.sync-row');
    rows.forEach((row, idx) => {
      row.classList.toggle('cursor', idx === state.editor.syncCursor);
    });
    const targetRow = rows[state.editor.syncCursor];
    if (targetRow) {
      scrollCardToCenter(els.syncSegmentsScroll, targetRow);
    }
  }

  function updateSyncPlayingRow(currentTime) {
    const idx = findActiveSegmentIndex(state.editor.segments, currentTime);
    const rows = els.syncSegmentsList.querySelectorAll('.sync-row');
    rows.forEach((row, i) => {
      row.classList.toggle('playing', i === idx);
    });
  }

  function updateSyncNextPreview() {
    const segs = state.editor.segments;
    const cursor = state.editor.syncCursor;
    if (segs.length === 0) {
      els.syncNextPreview.textContent = 'スクリプトがありません';
      els.btnStampNow.textContent = '今ここ！（次へ）';
      return;
    }

    if (cursor < segs.length) {
      const text = (segs[cursor].text_en || segs[cursor].text_ja || '').slice(0, 60);
      els.syncNextPreview.textContent = `次の打刻 #${cursor + 1}: ${text}`;
      els.btnStampNow.textContent = `今ここ！（#${cursor + 1} を記録）`;
    } else {
      els.syncNextPreview.textContent = '全チャンクの開始時刻を記録済み（最後の終了時刻を記録可能）';
      els.btnStampNow.textContent = '最後の終了時刻を記録';
    }
  }

  function stampCurrentTime() {
    const segs = state.editor.segments;
    if (segs.length === 0) return;

    const t = round2(audio.currentTime || 0);
    const cursor = state.editor.syncCursor;

    if (cursor < segs.length) {
      segs[cursor].start_sec = t;
      if (cursor > 0) {
        segs[cursor - 1].end_sec = t;
        syncRowInputsUpdate(cursor - 1);
      }
      syncRowInputsUpdate(cursor);
      state.editor.syncCursor = cursor + 1;
      updateSyncCursorClasses();
      updateSyncNextPreview();
    } else {
      const lastIdx = segs.length - 1;
      segs[lastIdx].end_sec = t;
      syncRowInputsUpdate(lastIdx);
      showToast(`最後のチャンク終了時刻を ${t}秒 に設定しました`, 'success');
    }
  }

  function syncRowInputsUpdate(idx) {
    const row = els.syncSegmentsList.querySelector(`.sync-row[data-idx="${idx}"]`);
    if (!row) return;
    const seg = state.editor.segments[idx];
    const startInput = row.querySelector('input[data-field="start_sec"]');
    const endInput = row.querySelector('input[data-field="end_sec"]');
    if (startInput) startInput.value = seg.start_sec ?? 0;
    if (endInput) endInput.value = seg.end_sec === '' || seg.end_sec == null ? '' : seg.end_sec;
  }

  async function saveTimestamps() {
    if (state.editor.segments.length === 0) {
      showToast('保存するチャンクがありません。', 'error');
      return;
    }

    // まだ教材自体が保存されていない場合は丸ごと saveLesson で保存
    if (!state.editor.lessonId || !state.editor.segments[0].segment_id) {
      await saveEditorLesson(false);
      return;
    }

    // 最後のチャンクの end_sec が空なら音声の総秒数で自動補完
    const lastSeg = state.editor.segments[state.editor.segments.length - 1];
    if ((lastSeg.end_sec === '' || lastSeg.end_sec == null) && isFinite(audio.duration) && audio.duration > 0) {
      lastSeg.end_sec = round2(audio.duration);
    }

    showOverlay('タイムスタンプを保存中...');
    try {
      const updates = state.editor.segments.map((s) => ({
        segment_id: s.segment_id,
        start_sec: round2(Number(s.start_sec || 0)),
        end_sec: s.end_sec === '' || s.end_sec == null ? '' : round2(Number(s.end_sec))
      }));

      const durationSec = isFinite(audio.duration) && audio.duration > 0
        ? round2(audio.duration)
        : state.editor.durationSec;

      await apiCall('updateTimestamps', {
        lesson_id: state.editor.lessonId,
        duration_sec: durationSec,
        updates
      });

      state.prefetchedLessons.delete(state.editor.lessonId);
      const fresh = await apiCall('getLesson', { lesson_id: state.editor.lessonId });
      state.currentLesson = fresh.lesson;
      state.currentSegments = (fresh.segments || []).sort((a, b) => a.seq - b.seq);
      state.currentVocabs = (fresh.vocabularies || []).sort((a, b) => a.seq - b.seq);

      audio.pause();
      hideOverlay();
      showToast('タイムスタンプを保存しました！', 'success');

      renderShadowingScreen();
      renderExplanationScreen();
      switchScreen('shadowing');
      loadAudioForLesson(state.currentLesson, false);
      loadLessons();
    } catch (err) {
      hideOverlay();
      showToast(`保存エラー: ${err.message}`, 'error', 4000);
    }
  }

  /* ==========================================================================
   * Settings Modal & Batch JSON Import
   * ======================================================================== */
  function openSettingsModal() {
    els.setApiUrl.value = state.settings.apiUrl || '';
    els.setPasscode.value = state.settings.passcode || '';
    els.setPasscode.type = 'password';
    els.btnTogglePasscode.textContent = '表示';
    els.setTheme.value = state.settings.theme || 'light';
    els.setAutoPlayNext.checked = state.settings.autoPlayNext !== false;
    els.setDemoMode.checked = Boolean(state.settings.demoMode);
    els.modalSettings.classList.remove('hidden');
  }

  function closeSettingsModal() {
    els.modalSettings.classList.add('hidden');
  }

  async function testConnection() {
    const apiUrl = els.setApiUrl.value.trim();
    const passcode = els.setPasscode.value;
    if (!apiUrl) {
      showToast('GASウェブアプリURLを入力してください。', 'error');
      return;
    }

    showOverlay('接続テスト中...');
    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        redirect: 'follow',
        body: JSON.stringify({ action: 'listLessons', passcode, payload: {} })
      });
      const json = await res.json();
      hideOverlay();
      if (json.ok) {
        const count = Array.isArray(json.data) ? json.data.length : 0;
        showToast(`接続成功！（登録教材: ${count}件）`, 'success', 3200);
      } else {
        showToast(`認証・APIエラー: ${json.error}`, 'error', 4000);
      }
    } catch (err) {
      hideOverlay();
      showToast(`接続失敗: ${err.message}`, 'error', 4000);
    }
  }

  async function handleJsonBatchImport(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const items = Array.isArray(parsed) ? parsed : parsed.items;
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error('JSON内にインポート対象（items配列）が見つかりません。');
      }

      if (!confirm(`${items.length}件の教材を一括インポートしますか？`)) {
        return;
      }

      showOverlay(`${items.length}件の教材をインポート中...`);
      const res = await apiCall('importLessons', { items });
      hideOverlay();
      closeSettingsModal();
      showToast(`${res.imported_count}件の教材をインポートしました！`, 'success', 3500);
      await loadLessons();
    } catch (err) {
      hideOverlay();
      showToast(`インポートエラー: ${err.message}`, 'error', 4000);
    }
  }

  /* ==========================================================================
   * Utilities
   * ======================================================================== */
  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('音声ファイルの読み込みに失敗しました。'));
      reader.readAsDataURL(file);
    });
  }

  function probeAudioDuration(blobUrl) {
    return new Promise((resolve) => {
      const probe = new Audio();
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        const d = isFinite(probe.duration) ? round2(probe.duration) : null;
        resolve(d);
      };
      probe.onerror = () => resolve(null);
      probe.src = blobUrl;
    });
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function formatTimeDec(sec) {
    const val = Math.max(0, Number(sec || 0));
    const m = Math.floor(val / 60);
    const r = (val % 60).toFixed(1).padStart(4, '0');
    return `${m}:${r}`;
  }

  function round2(n) {
    return Math.round(Number(n || 0) * 100) / 100;
  }

  function formatNowTokyo() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeAttr(str) {
    return escapeHtml(str);
  }

  function renderSimpleMarkdown(md) {
    const escaped = escapeHtml(md);
    const lines = escaped.split(/\r?\n/);
    let html = '';
    let inList = false;

    const inlineFormat = (s) =>
      s
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<code>$1</code>');

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (inList) { html += '</ul>'; inList = false; }
        continue;
      }
      if (/^###\s+/.test(line)) {
        if (inList) { html += '</ul>'; inList = false; }
        html += `<h3>${inlineFormat(line.replace(/^###\s+/, ''))}</h3>`;
      } else if (/^##\s+/.test(line)) {
        if (inList) { html += '</ul>'; inList = false; }
        html += `<h2>${inlineFormat(line.replace(/^##\s+/, ''))}</h2>`;
      } else if (/^#\s+/.test(line)) {
        if (inList) { html += '</ul>'; inList = false; }
        html += `<h1>${inlineFormat(line.replace(/^#\s+/, ''))}</h1>`;
      } else if (/^[-*・]\s+/.test(line)) {
        if (!inList) { html += '<ul>'; inList = true; }
        html += `<li>${inlineFormat(line.replace(/^[-*・]\s+/, ''))}</li>`;
      } else {
        if (inList) { html += '</ul>'; inList = false; }
        html += `<p>${inlineFormat(line)}</p>`;
      }
    }
    if (inList) html += '</ul>';
    return html;
  }

  /* ==========================================================================
   * Event Bindings
   * ======================================================================== */
  function bindEvents() {
    // --- Audio Events ---
    audio.addEventListener('loadedmetadata', () => {
      if (isFinite(audio.duration)) {
        els.timeDuration.textContent = formatTime(audio.duration);
        els.seekBar.max = audio.duration;
        els.syncSeekBar.max = audio.duration;
      }
      audio.playbackRate = state.activeScreen === 'editor' && state.editor.step === 3
        ? state.editor.syncSpeed
        : state.settings.playbackRate;
      audio.preservesPitch = true;
      audio.webkitPreservesPitch = true;
    });

    audio.addEventListener('play', () => {
      updatePlayButtonsUI();
      startSyncLoop();
    });

    audio.addEventListener('pause', () => {
      updatePlayButtonsUI();
    });

    audio.addEventListener('timeupdate', () => {
      if (audio.paused) return;
      syncUIWithTime(audio.currentTime || 0, false);

      // 90%以上再生で自動的に1回カウント（同一セッション1回限り）
      if (
        state.currentLesson &&
        state.activeScreen !== 'editor' &&
        state.practiceCountedForId !== state.currentLesson.lesson_id &&
        isFinite(audio.duration) &&
        audio.duration > 5 &&
        audio.currentTime / audio.duration >= 0.9
      ) {
        state.practiceCountedForId = state.currentLesson.lesson_id;
        incrementPracticeCount(false);
      }
    });

    audio.addEventListener('ended', async () => {
      if (
        state.repeatChunk &&
        (state.activeScreen === 'shadowing' || state.activeScreen === 'explanation') &&
        state.currentSegments.length > 0
      ) {
        const idx = state.repeatIndex >= 0 ? state.repeatIndex : state.currentSegments.length - 1;
        const seg = state.currentSegments[idx];
        if (seg) {
          audio.currentTime = Number(seg.start_sec || 0);
          safePlay();
          return;
        }
      }

      updatePlayButtonsUI();

      if (
        state.currentLesson &&
        state.activeScreen !== 'editor' &&
        state.practiceCountedForId !== state.currentLesson.lesson_id
      ) {
        state.practiceCountedForId = state.currentLesson.lesson_id;
        incrementPracticeCount(false);
      }

      // 連続再生：再生終了後に次の音声付き教材へ自動遷移して再生
      if (
        state.settings.autoPlayNext !== false &&
        !state.isAutoAdvancing &&
        state.currentLesson &&
        (state.activeScreen === 'shadowing' || state.activeScreen === 'explanation')
      ) {
        const nextLesson = getNextPlayableLesson(state.currentLesson.lesson_id);
        if (nextLesson) {
          state.isAutoAdvancing = true;
          try {
            showToast(`次の教材へ移動: ${nextLesson.title}`, 'info', 2200);
            await openLesson(nextLesson.lesson_id, {
              autoPlay: true,
              targetScreen: state.activeScreen
            });
          } finally {
            state.isAutoAdvancing = false;
          }
        }
      }
    });

    // --- Home Screen ---
    els.btnRefreshLessons.addEventListener('click', loadLessons);
    els.btnOpenSettings.addEventListener('click', openSettingsModal);
    els.btnEmptySettings.addEventListener('click', openSettingsModal);
    els.btnAddLesson.addEventListener('click', openNewLessonEditor);
    els.btnEmptyDemo.addEventListener('click', () => {
      state.settings.demoMode = true;
      saveSettings();
      showToast('デモモードをONにしました', 'success');
      loadLessons();
    });

    // --- Shadowing Screen ---
    els.btnShadowBack.addEventListener('click', () => {
      audio.pause();
      updatePlayButtonsUI();
      switchScreen('home');
      renderLessonList();
    });

    els.btnOpenExplanation.addEventListener('click', () => {
      // 音声はそのまま維持して解説画面へ遷移
      switchScreen('explanation');
    });

    els.btnShadowMenu.addEventListener('click', () => {
      els.modalLessonMenu.classList.remove('hidden');
    });

    // 手動スクロール検出 → 自動スクロール一時抑制
    const markManualScroll = () => {
      state.manualScrollUntil = Date.now() + 4500;
      if (!audio.paused && state.activeSegmentIndex >= 0) {
        els.btnResumeAutoscroll.classList.remove('hidden');
      }
    };
    els.scriptScroll.addEventListener('touchstart', markManualScroll, { passive: true });
    els.scriptScroll.addEventListener('wheel', markManualScroll, { passive: true });
    els.scriptScroll.addEventListener('pointerdown', markManualScroll, { passive: true });

    els.btnResumeAutoscroll.addEventListener('click', () => {
      state.manualScrollUntil = 0;
      els.btnResumeAutoscroll.classList.add('hidden');
      updateActiveChunkHighlight(true);
    });

    // 表示モード切替
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => applyDisplayMode(btn.dataset.mode));
    });

    // 速度切替
    document.querySelectorAll('.speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => applyPlaybackRate(Number(btn.dataset.rate)));
    });

    // シークバー
    els.seekBar.addEventListener('input', () => {
      state.isSeeking = true;
      els.timeCurrent.textContent = formatTime(Number(els.seekBar.value));
    });
    els.seekBar.addEventListener('change', () => {
      const target = Number(els.seekBar.value);
      if (audio.src) {
        audio.currentTime = target;
      }
      state.isSeeking = false;
      syncUIWithTime(target, false);
    });

    // 再生ボタン群
    els.btnRewind3.addEventListener('click', () => rewindSeconds(3));
    els.btnPlayPause.addEventListener('click', togglePlayPause);
    els.btnRepeatChunk.addEventListener('click', () => {
      state.repeatChunk = !state.repeatChunk;
      if (state.repeatChunk) {
        state.repeatIndex = state.activeSegmentIndex >= 0 ? state.activeSegmentIndex : 0;
      } else {
        state.repeatIndex = -1;
      }
      updateRepeatUI();
    });

    // --- Explanation Screen ---
    const closeExplanation = () => {
      switchScreen('shadowing');
      updateActiveChunkHighlight(false);
    };
    els.btnExpBack.addEventListener('click', closeExplanation);
    els.btnExpClose.addEventListener('click', closeExplanation);
    els.btnMiniRewind.addEventListener('click', () => rewindSeconds(3));
    els.btnMiniPlay.addEventListener('click', togglePlayPause);

    // --- Action Sheet (Lesson Menu) ---
    const closeLessonMenu = () => els.modalLessonMenu.classList.add('hidden');
    els.menuClose.addEventListener('click', closeLessonMenu);
    els.modalLessonMenu.addEventListener('click', (e) => {
      if (e.target === els.modalLessonMenu) closeLessonMenu();
    });
    els.menuOpenSync.addEventListener('click', () => {
      closeLessonMenu();
      openEditLessonEditor(3);
    });
    els.menuEditLesson.addEventListener('click', () => {
      closeLessonMenu();
      openEditLessonEditor(1);
    });
    els.menuIncrementPractice.addEventListener('click', () => {
      closeLessonMenu();
      incrementPracticeCount(true);
    });
    els.menuReloadAudio.addEventListener('click', async () => {
      closeLessonMenu();
      if (state.currentLesson) {
        await loadAudioForLesson(state.currentLesson, true);
        showToast('音声を再取得しました', 'success');
      }
    });
    els.menuDeleteLesson.addEventListener('click', async () => {
      closeLessonMenu();
      if (!state.currentLesson) return;
      if (!confirm(`「${state.currentLesson.title}」を削除しますか？\nスプレッドシートとGoogleドライブの音声も削除されます。`)) {
        return;
      }
      showOverlay('教材を削除中...');
      try {
        audio.pause();
        await apiCall('deleteLesson', { lesson_id: state.currentLesson.lesson_id });
        state.currentLesson = null;
        hideOverlay();
        showToast('教材を削除しました', 'success');
        switchScreen('home');
        await loadLessons();
      } catch (err) {
        hideOverlay();
        showToast(`削除エラー: ${err.message}`, 'error', 4000);
      }
    });

    // --- Screen 4: Editor ---
    els.btnEditorCancel.addEventListener('click', () => {
      audio.pause();
      updatePlayButtonsUI();
      if (state.editor.returnTo === 'shadowing' && state.currentLesson) {
        switchScreen('shadowing');
      } else {
        switchScreen('home');
      }
    });

    document.querySelectorAll('.step-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const nextStep = Number(tab.dataset.step);
        if (nextStep === 2 && !validateStep1()) return;
        if (nextStep === 3 && !validateStep1()) return;
        setEditorStep(nextStep);
      });
    });

    els.edAudioFile.addEventListener('change', async () => {
      const file = els.edAudioFile.files && els.edAudioFile.files[0];
      if (!file) return;
      clearEditorLocalBlob();
      state.editor.audioFile = file;
      state.editor.audioLocalBlobUrl = URL.createObjectURL(file);
      const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
      const dur = await probeAudioDuration(state.editor.audioLocalBlobUrl);
      state.editor.durationSec = dur;
      els.edAudioLabel.textContent = file.name;
      els.edAudioMeta.textContent = `${sizeMB} MB${dur ? ` ・ ${formatTime(dur)}` : ''}`;
    });

    els.btnStep1Next.addEventListener('click', () => {
      if (validateStep1()) setEditorStep(2);
    });

    els.btnBulkReplace.addEventListener('click', () => {
      const parsed = parseBulkScript(els.bulkEn.value, els.bulkJa.value);
      if (parsed.length === 0) {
        showToast('英文テキストを入力してください。', 'error');
        return;
      }
      state.editor.segments = parsed;
      renderEditorSegments();
      showToast(`${parsed.length}件のチャンクに分割しました`, 'success');
    });

    els.btnBulkAppend.addEventListener('click', () => {
      const parsed = parseBulkScript(els.bulkEn.value, els.bulkJa.value);
      if (parsed.length === 0) {
        showToast('英文テキストを入力してください。', 'error');
        return;
      }
      const existing = state.editor.segments.filter(
        (s) => (s.text_en || '').trim() || (s.text_ja || '').trim()
      );
      state.editor.segments = existing.concat(parsed);
      renderEditorSegments();
      showToast(`${parsed.length}件のチャンクを追加しました`, 'success');
    });

    els.btnAddSegment.addEventListener('click', () => {
      state.editor.segments.push(createEmptySegment());
      renderEditorSegments();
    });

    els.btnBulkVocab.addEventListener('click', () => {
      const parsed = parseBulkVocab(els.bulkVocab.value);
      if (parsed.length === 0) {
        showToast('「単語 | 品詞 | 意味」形式で入力してください。', 'error');
        return;
      }
      state.editor.vocabs = state.editor.vocabs.concat(parsed);
      els.bulkVocab.value = '';
      renderEditorVocabs();
      showToast(`${parsed.length}件の語句を追加しました`, 'success');
    });

    els.btnAddVocab.addEventListener('click', () => {
      state.editor.vocabs.push({ term: '', pos: '', meaning: '' });
      renderEditorVocabs();
    });

    els.btnStep2Prev.addEventListener('click', () => setEditorStep(1));
    els.btnSaveOnly.addEventListener('click', () => saveEditorLesson(false));
    els.btnSaveToSync.addEventListener('click', () => saveEditorLesson(true));

    // --- Step 3: Sync Editor ---
    els.btnSyncPlay.addEventListener('click', togglePlayPause);
    els.btnSyncRewind.addEventListener('click', () => rewindSeconds(3));
    els.btnSyncSpeed.addEventListener('click', () => {
      const cycle = [1, 0.75, 0.9];
      const next = cycle[(cycle.indexOf(state.editor.syncSpeed) + 1) % cycle.length];
      state.editor.syncSpeed = next;
      audio.playbackRate = next;
      audio.preservesPitch = true;
      audio.webkitPreservesPitch = true;
      els.btnSyncSpeed.textContent = `${next}x`;
    });
    els.btnSyncAuto.addEventListener('click', () => {
      const dur = isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : Number(state.editor.durationSec || 0);
      if (!dur || dur <= 0) {
        showToast('音声の長さを取得できません。先にMP3を読み込んでください。', 'error');
        return;
      }
      state.editor.segments = estimateSegmentTimestamps(state.editor.segments, dur);
      renderSyncSegmentsList();
      updateSyncNextPreview();
      showToast('音声長に合わせて仮タイムスタンプを配分しました。「タイムスタンプを保存」を押してください。', 'success', 3500);
    });
    els.btnSyncReset.addEventListener('click', () => {
      audio.pause();
      if (audio.src) audio.currentTime = 0;
      state.editor.syncCursor = 0;
      updateSyncCursorClasses();
      updateSyncNextPreview();
      syncUIWithTime(0, false);
    });

    els.syncSeekBar.addEventListener('input', () => {
      state.isSeeking = true;
      els.syncTimeDisplay.textContent = formatTimeDec(Number(els.syncSeekBar.value));
    });
    els.syncSeekBar.addEventListener('change', () => {
      const target = Number(els.syncSeekBar.value);
      if (audio.src) audio.currentTime = target;
      state.isSeeking = false;
      syncUIWithTime(target, false);
    });

    els.btnStampNow.addEventListener('click', stampCurrentTime);
    els.btnStep3Prev.addEventListener('click', () => setEditorStep(2));
    els.btnSaveTimestamps.addEventListener('click', saveTimestamps);

    // --- Settings Modal ---
    els.btnCloseSettings.addEventListener('click', closeSettingsModal);
    els.modalSettings.addEventListener('click', (e) => {
      if (e.target === els.modalSettings) closeSettingsModal();
    });
    els.btnTogglePasscode.addEventListener('click', () => {
      const isHidden = els.setPasscode.type === 'password';
      els.setPasscode.type = isHidden ? 'text' : 'password';
      els.btnTogglePasscode.textContent = isHidden ? '隠す' : '表示';
    });
    els.btnTestConnection.addEventListener('click', testConnection);
    els.btnSaveSettings.addEventListener('click', () => {
      state.settings.apiUrl = els.setApiUrl.value.trim();
      state.settings.passcode = els.setPasscode.value;
      state.settings.theme = els.setTheme.value;
      state.settings.autoPlayNext = els.setAutoPlayNext.checked;
      state.settings.demoMode = els.setDemoMode.checked;
      saveSettings();
      applyTheme();
      closeSettingsModal();
      showToast('設定を保存しました', 'success');
      loadLessons();
    });

    els.inputImportJson.addEventListener('change', async () => {
      const file = els.inputImportJson.files && els.inputImportJson.files[0];
      els.inputImportJson.value = '';
      if (file) await handleJsonBatchImport(file);
    });

    els.btnClearAudioCache.addEventListener('click', async () => {
      await idbClearAudio();
      showToast('音声キャッシュを削除しました', 'success');
    });
  }

  /* ==========================================================================
   * Service Worker & Boot
   * ======================================================================== */
  function registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function init() {
    applyTheme();
    bindEvents();
    registerServiceWorker();
    loadLessons();
  }

  init();
})();
