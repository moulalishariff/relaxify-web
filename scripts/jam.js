'use strict'
// No-login Jam sessions powered by Supabase Realtime (Broadcast + Presence).
// Low-latency sync: shares resolved stream URL + NTP-style clock offset + live timestamp compensation.
const JAM_CONFIG = {
  supabaseUrl: 'https://njxzrmzaqtcqtubqjycl.supabase.co',
  supabaseKey: 'sb_publishable_0sGRhNtiY1xfJUxDGew8vA_RJiWCw8f',
}

;(() => {
  const NICK_KEY = 'relaxify-jam-nick'
  const ID_KEY = 'relaxify-jam-id'
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm'
  const DRIFT_SEC = 0.45
  const HEARTBEAT_MS = 2000

  let client = null
  let channel = null
  let roomCode = ''
  let hostId = ''
  let members = []
  let applyingRemote = false
  let lastBroadcastKey = ''
  let lastTrackSourceId = ''
  let heartbeatTimer = null
  let clockOffsetMs = 0 // estimated (hostTime - localTime)
  let lastRttMs = 0
  let pendingJoinCode = (new URLSearchParams(location.search).get('jam') || '').toLowerCase()

  const clientId = (() => {
    let saved = localStorage.getItem(ID_KEY)
    if (!saved) {
      saved = crypto.randomUUID()
      localStorage.setItem(ID_KEY, saved)
    }
    return saved
  })()

  const getNick = () => localStorage.getItem(NICK_KEY) || ''
  const setNick = (name) =>
    localStorage.setItem(NICK_KEY, String(name || '').trim().slice(0, 24) || 'Listener')

  const isHost = () => Boolean(roomCode && channel && (!hostId || hostId === clientId))
  const nowHostTime = () => Date.now() + clockOffsetMs

  function makeCode(len = 6) {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789'
    const bytes = new Uint8Array(len)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => chars[b % chars.length]).join('')
  }

  function extractRoomCode(raw) {
    const text = String(raw || '').trim()
    if (!text) return ''
    try {
      const u = new URL(text)
      const q = u.searchParams.get('jam')
      if (q && /^[a-z0-9]{4,24}$/i.test(q)) return q.toLowerCase()
    } catch {}
    const m = text.match(/[?&]jam=([a-z0-9]{4,24})/i)
    if (m) return m[1].toLowerCase()
    return /^[a-z0-9]{4,24}$/i.test(text) ? text.toLowerCase() : ''
  }

  function roomLink(code = roomCode) {
    const u = new URL(location.href)
    u.search = ''
    u.hash = ''
    u.searchParams.set('jam', code)
    return u.toString()
  }

  function setUrlRoom(code) {
    const u = new URL(location.href)
    if (code) u.searchParams.set('jam', code)
    else u.searchParams.delete('jam')
    history.replaceState(null, '', u.pathname + u.search + u.hash)
  }

  function isConfigured() {
    return Boolean(JAM_CONFIG.supabaseUrl.trim() && JAM_CONFIG.supabaseKey.trim())
  }

  async function ensureClient() {
    if (client) return client
    const { createClient } = await import(SDK_URL)
    client = createClient(JAM_CONFIG.supabaseUrl.trim(), JAM_CONFIG.supabaseKey.trim(), {
      realtime: { params: { eventsPerSecond: 20 } },
    })
    return client
  }

  function currentTrackMeta() {
    if (!song || !songs[song]) return null
    const s = songs[song]
    if (s.local || !isSaavn(s)) return null
    const rawUrl = audio.currentSrc || audio.src || ''
    const streamUrl = httpsOnly(rawUrl)
    return {
      sourceId: s.sourceId,
      title: s.title || '',
      artist: s.artist || '',
      album: s.album || '',
      duration: Number(s.duration) || 0,
      cover: httpsOnly(s.cover || ''),
      permalink: safeLink(s.link || s.permalink || '') ? (s.link || s.permalink) : '',
      streamUrl: streamUrl || '',
    }
  }

  function trackMetaFor(k) {
    const s = k ? songs[k] : null
    if (!s || s.local || !isSaavn(s)) return null
    return {
      sourceId: s.sourceId,
      title: s.title || '',
      artist: s.artist || '',
      album: s.album || '',
      duration: Number(s.duration) || 0,
      cover: httpsOnly(s.cover || ''),
      permalink: safeLink(s.link || s.permalink || '') ? (s.link || s.permalink) : '',
    }
  }

  function buildPayload() {
    const track = currentTrackMeta()
    const startIdx = Math.max(0, typeof qi === 'number' ? qi : 0)
    const syncedQueue = (Array.isArray(queue) ? queue : [])
      .slice(startIdx, startIdx + 25)
      .map(trackMetaFor)
      .filter(Boolean)
    return {
      hostId: hostId || clientId,
      senderId: clientId,
      track,
      queue: syncedQueue,
      playing: !audio.paused,
      positionSec: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
      updatedAt: Date.now(),
    }
  }

  function broadcastSync(force = false) {
    if (!channel || applyingRemote) return
    const s = song ? songs[song] : null
    if (s?.local) {
      if (force) notify('Local files cannot be synced in a Jam.')
      return
    }
    const payload = buildPayload()
    if (!payload.track) return
    const key = `${payload.track.sourceId}|${payload.playing}|${Math.floor(payload.positionSec * 4)}`
    if (!force && key === lastBroadcastKey) return
    lastBroadcastKey = key
    channel.send({ type: 'broadcast', event: 'sync', payload })
  }

  function startHeartbeat() {
    stopHeartbeat()
    heartbeatTimer = setInterval(() => {
      if (!channel || !roomCode || audio.paused || applyingRemote) return
      if (isHost() && currentTrackMeta()) broadcastSync(false)
    }, HEARTBEAT_MS)
  }

  function stopHeartbeat() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
  }

  function pingClock() {
    if (!channel || isHost()) return
    channel.send({
      type: 'broadcast',
      event: 'ping',
      payload: { senderId: clientId, t0: Date.now() },
    })
  }

  function computeExpectedTime(payload) {
    const base = Number(payload.positionSec) || 0
    if (!payload.playing) return Math.max(0, base)
    const elapsedSec = Math.max(0, (nowHostTime() - (Number(payload.updatedAt) || nowHostTime())) / 1000)
    return base + elapsedSec
  }

  function seekToTarget(targetSec) {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return false
    const clamped = Math.min(Math.max(0, targetSec), Math.max(0, audio.duration - 0.35))
    if (Math.abs(audio.currentTime - clamped) > DRIFT_SEC) {
      audio.currentTime = clamped
      return true
    }
    return false
  }

  async function applyRemoteSync(payload) {
    if (!payload || payload.senderId === clientId || !payload.track) return
    hostId = payload.hostId || hostId
    const t = payload.track

    applyingRemote = true
    try {
      const sameSong = song && songs[song]?.sourceId === t.sourceId
      if (!sameSong) {
        // Pre-seed streamCache with host's resolved HTTPS URL to skip the JioSaavn API round-trip
        if (t.streamUrl && typeof streamCache !== 'undefined') {
          streamCache.set(t.sourceId, { url: t.streamUrl, expiry: Date.now() + 240000 })
        }
        const localKey = upsertRelease({
          id: t.sourceId,
          title: t.title,
          artist: t.artist,
          album: t.album,
          duration: t.duration,
          cover: t.cover,
          link: t.permalink,
        })
        const remoteKeys = []
        if (Array.isArray(payload.queue)) {
          for (const item of payload.queue) {
            if (!item?.sourceId) continue
            const rk = item.sourceId === t.sourceId
              ? localKey
              : upsertRelease({
                  id: item.sourceId,
                  title: item.title,
                  artist: item.artist,
                  album: item.album,
                  duration: item.duration,
                  cover: item.cover,
                  link: item.permalink,
                })
            if (!remoteKeys.includes(rk)) remoteKeys.push(rk)
          }
        }
        const nextQueue = remoteKeys.length ? remoteKeys : [localKey]
        if (!nextQueue.includes(localKey)) nextQueue.unshift(localKey)
        lastTrackSourceId = t.sourceId
        await play(localKey, nextQueue, false, '', false)
      }

      // Compute target AFTER track load/buffering so any load delay is compensated accurately
      const applyPosition = () => {
        const target = computeExpectedTime(payload)
        seekToTarget(target)
      }

      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        applyPosition()
      } else {
        const onMeta = () => {
          audio.removeEventListener('loadedmetadata', onMeta)
          applyPosition()
        }
        audio.addEventListener('loadedmetadata', onMeta)
      }

      if (payload.playing && audio.paused) {
        await audio.play().catch(() => notify('Tap play to sync with the Jam.'))
        // Re-check once playback actually starts in case audio buffer took time
        applyPosition()
      } else if (!payload.playing && !audio.paused) {
        audio.pause()
      }
      if (view === 'jam') render()
    } finally {
      setTimeout(() => { applyingRemote = false }, 150)
    }
  }

  function refreshMembers() {
    if (!channel) {
      members = []
      return
    }
    const stateMap = channel.presenceState()
    const list = []
    for (const entries of Object.values(stateMap)) {
      for (const e of entries) {
        list.push({ id: e.id, name: e.name || 'Listener', joinedAt: e.joinedAt || 0 })
      }
    }
    list.sort((a, b) => a.joinedAt - b.joinedAt)
    members = list
    if (members.length && !members.some((m) => m.id === hostId)) {
      hostId = members[0].id
      if (isHost()) startHeartbeat()
    }
    if (view === 'jam') render()
    if (view === 'library') render()
  }

  async function joinRoom(code, asHost = false) {
    if (!isConfigured()) {
      notify('Configure Supabase in scripts/jam.js first.')
      return
    }
    const nick = getNick() || 'Listener'
    await leaveRoom(false)
    code = String(code || '').trim().toLowerCase()
    roomCode = code
    hostId = asHost ? clientId : ''
    clockOffsetMs = 0
    setUrlRoom(code)
    notify(asHost ? 'Starting Jam...' : 'Joining Jam...')

    try {
      const sb = await ensureClient()
      channel = sb.channel(`relaxify-jam:${code}`, {
        config: { broadcast: { self: false }, presence: { key: clientId } },
      })

      channel
        .on('broadcast', { event: 'sync' }, ({ payload }) => applyRemoteSync(payload))
        .on('broadcast', { event: 'request_sync' }, ({ payload }) => {
          if (payload?.senderId !== clientId && isHost() && currentTrackMeta()) {
            broadcastSync(true)
          }
        })
        .on('broadcast', { event: 'ping' }, ({ payload }) => {
          if (payload?.senderId !== clientId && isHost()) {
            channel.send({
              type: 'broadcast',
              event: 'pong',
              payload: { targetId: payload.senderId, t0: payload.t0, hostNow: Date.now() },
            })
          }
        })
        .on('broadcast', { event: 'pong' }, ({ payload }) => {
          if (payload?.targetId === clientId) {
            const t1 = Date.now()
            lastRttMs = Math.max(0, t1 - payload.t0)
            clockOffsetMs = payload.hostNow + lastRttMs / 2 - t1
          }
        })
        .on('presence', { event: 'sync' }, refreshMembers)

      await new Promise((resolve, reject) => {
        channel.subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await channel.track({ id: clientId, name: nick, joinedAt: Date.now() })
            resolve()
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            reject(new Error('Could not connect to Jam room.'))
          }
        })
      })

      if (asHost) {
        startHeartbeat()
        if (currentTrackMeta()) broadcastSync(true)
        notify('Jam started! Share the link.')
      } else {
        pingClock()
        channel.send({ type: 'broadcast', event: 'request_sync', payload: { senderId: clientId } })
        notify('Joined Jam!')
      }
      render()
    } catch (e) {
      notify(e?.message || 'Could not join Jam.')
      await leaveRoom(false)
    }
  }

  async function leaveRoom(toast = true) {
    stopHeartbeat()
    if (channel) {
      try { await channel.untrack() } catch {}
      try { await client?.removeChannel(channel) } catch {}
      channel = null
    }
    roomCode = ''
    hostId = ''
    members = []
    clockOffsetMs = 0
    lastRttMs = 0
    lastBroadcastKey = ''
    setUrlRoom('')
    if (toast) notify('Left Jam.')
    if (view === 'jam' || view === 'library') render()
  }

  async function copyLink() {
    const link = roomLink()
    try {
      await navigator.clipboard.writeText(link)
      notify('Jam link copied!')
    } catch {
      const inp = document.getElementById('jam-link')
      inp?.select()
      notify('Copy the link from the box.')
    }
  }

  async function copyCode() {
    const display = roomCode.toUpperCase()
    try {
      await navigator.clipboard.writeText(display)
      notify('Jam code copied: ' + display)
    } catch {
      notify('Code: ' + display)
    }
  }

  function renderJamPage() {
    const header =
      '<header>' +
      btn('back', 'chevron-left', '', 'round', 'Back') +
      '<h1 class="grow">Jam</h1>' +
      search() +
      '</header>'

    if (!isConfigured()) {
      main.innerHTML =
        header +
        '<section class="jam-page">' +
        '<h2>Jam setup needed</h2>' +
        '<p>Add your Supabase Project URL and publishable key to <code>JAM_CONFIG</code> in <code>scripts/jam.js</code>.</p>' +
        '</section>'
      return
    }

    if (roomCode && channel) {
      const link = roomLink()
      const memberRows = (members.length ? members : [{ id: clientId, name: getNick() || 'You' }])
        .map(
          (m) =>
            '<li class="jam-member">' +
            '<span class="jam-dot"></span>' +
            '<span class="grow">' + esc(m.name) + (m.id === clientId ? ' (You)' : '') + '</span>' +
            (m.id === hostId ? '<small class="jam-badge">Host</small>' : '') +
            '</li>',
        )
        .join('')

      main.innerHTML =
        header +
        '<section class="jam-page">' +
        '<div class="jam-card">' +
        '<div class="jam-status"><span class="jam-dot"></span><b>Live Jam session</b>' +
        (lastRttMs ? '<small class="jam-rtt">' + Math.round(lastRttMs) + ' ms</small>' : '') +
        '</div>' +
        '<div class="jam-code-row">' +
        '<div><small class="jam-code-label">Jam code</small><div class="jam-code">' + esc(roomCode.toUpperCase()) + '</div></div>' +
        '<button class="pill" data-jam="copy-code">Copy code</button>' +
        '</div>' +
        '<p>Share the code (stays inside your Home Screen app) or the link below.</p>' +
        '<input type="text" readonly id="jam-link" value="' + esc(link) + '" />' +
        '<div class="jam-actions">' +
        '<button class="pill" data-jam="copy">Copy link</button>' +
        (navigator.share ? '<button class="primary" data-jam="native-share">Share</button>' : '') +
        '<button class="pill jam-leave" data-jam="leave">Leave Jam</button>' +
        '</div>' +
        '</div>' +
        '<div class="jam-card">' +
        '<h2>In this Jam (' + (members.length || 1) + ')</h2>' +
        '<ul class="jam-members">' + memberRows + '</ul>' +
        '</div>' +
        '</section>'
      return
    }

    const isInvite = Boolean(pendingJoinCode)
    main.innerHTML =
      header +
      '<section class="jam-page">' +
      '<div class="jam-card">' +
      '<h2>' + (isInvite ? 'Join Jam session' : 'Start a Jam') + '</h2>' +
      '<p>' +
      (isInvite
        ? 'Enter your name and tap Join to listen in sync with your friend.'
        : 'Create a shareable link so you and your friend listen to the same songs in sync — no sign-in needed.') +
      '</p>' +
      '<input type="text" id="jam-nick" maxlength="24" placeholder="Your display name" value="' + esc(getNick()) + '" />' +
      '<div class="jam-actions">' +
      (isInvite
        ? '<button class="pill" data-jam="clear-invite">Cancel</button>' +
          '<button class="primary" data-jam="confirm-join" data-code="' + esc(pendingJoinCode) + '">Join Jam</button>'
        : '<button class="primary" data-jam="confirm-start">Create Jam link</button>') +
      '</div>' +
      '</div>' +
      (isInvite
        ? ''
        : '<div class="jam-card">' +
          '<h2>Join with code or link</h2>' +
          '<p>Paste a friend\x27s 6-character code or Jam link to stay inside this app.</p>' +
          '<input type="text" id="jam-join-input" placeholder="e.g. K9M2P7 or paste link" autocomplete="off" autocapitalize="characters" />' +
          '<div class="jam-actions">' +
          '<button class="pill" data-jam="paste-join">Paste</button>' +
          '<button class="primary" data-jam="join-by-code">Join</button>' +
          '</div>' +
          '</div>') +
      '</section>'
  }

  function injectLibraryTile() {
    if (view !== 'library') return
    const hdr = document.querySelector('main header')
    if (!hdr || hdr.querySelector('[data-jam="open-page"]')) return
    const label = roomCode && channel ? 'Jam (' + (members.length || 1) + ' live)' : 'Jam'
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'round icon-act' + (roomCode && channel ? ' active' : '')
    b.setAttribute('data-jam', 'open-page')
    b.setAttribute('aria-label', label)
    b.title = label
    b.innerHTML = icon('audio-lines')
    const plusBtn = hdr.querySelector('[data-a="new"]')
    if (plusBtn) plusBtn.before(b)
    else hdr.appendChild(b)
    hdr.classList.add('has-icons')
  }

  // Audio listeners (additive — won't overwrite app.js or features.js handlers)
  audio.addEventListener('play', () => broadcastSync(true))
  audio.addEventListener('pause', () => broadcastSync(true))
  audio.addEventListener('seeked', () => broadcastSync(true))
  audio.addEventListener('ended', () => {
    if (!channel || !roomCode) return
    if (isHost()) {
      setTimeout(() => broadcastSync(true), 250)
    } else if (!queue[qi + 1]) {
      channel.send({ type: 'broadcast', event: 'request_sync', payload: { senderId: clientId } })
    }
  })
  audio.addEventListener('loadedmetadata', () => {
    const srcId = song ? songs[song]?.sourceId : ''
    if (srcId && srcId !== lastTrackSourceId) {
      lastTrackSourceId = srcId
      broadcastSync(true)
    }
  })

  // Click delegation for Jam controls
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-jam]')
    if (!el) return
    const action = el.getAttribute('data-jam')
    if (action === 'open-page') { go('jam'); return }
    if (action === 'clear-invite') { pendingJoinCode = ''; setUrlRoom(''); render(); return }
    if (action === 'leave') { await leaveRoom(true); return }
    if (action === 'copy') { await copyLink(); return }
    if (action === 'copy-code') { await copyCode(); return }
    if (action === 'paste-join') {
      const inp = document.getElementById('jam-join-input')
      try {
        const text = await navigator.clipboard.readText()
        if (inp) inp.value = text.trim()
        const code = extractRoomCode(text)
        if (code) notify('Ready to join ' + code.toUpperCase())
      } catch {
        inp?.focus()
        notify('Long-press the box to paste.')
      }
      return
    }
    if (action === 'join-by-code') {
      const raw = document.getElementById('jam-join-input')?.value || ''
      const code = extractRoomCode(raw)
      if (!code) return notify('Enter a valid Jam code or link.')
      const nickInput = document.getElementById('jam-nick')
      setNick(nickInput?.value || getNick() || 'Listener')
      audio.muted = false
      await joinRoom(code, false)
      return
    }
    if (action === 'native-share') {
      try { await navigator.share({ title: 'Join my relaxify Jam', url: roomLink() }) } catch {}
      return
    }
    if (action === 'confirm-start' || action === 'confirm-join') {
      const nickInput = document.getElementById('jam-nick')
      setNick(nickInput?.value || 'Listener')
      const code = action === 'confirm-join' ? (el.getAttribute('data-code') || pendingJoinCode) : makeCode()
      pendingJoinCode = ''
      // Unlock audio element on direct user gesture for autoplay reliability
      audio.muted = false
      await joinRoom(code, action === 'confirm-start')
    }
  })

  // Wrap render() cleanly without modifying main header (Search button stays untouched)
  const prevRender = render
  render = function () {
    if (view === 'jam') {
      prevRender()
      renderJamPage()
      return
    }
    prevRender()
    injectLibraryTile()
  }
  injectLibraryTile()

  // Opening a ?jam=<code> link goes straight to the Jam page (no floating overlay)
  if (pendingJoinCode && /^[a-z0-9]{4,24}$/i.test(pendingJoinCode)) {
    setTimeout(() => go('jam'), 150)
  }

  window.addEventListener('beforeunload', () => {
    stopHeartbeat()
    if (channel) { try { channel.untrack() } catch {} }
  })
})()
