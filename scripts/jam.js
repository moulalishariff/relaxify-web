'use strict'
// No-login Jam sessions powered by Supabase Realtime (Broadcast + Presence).
// Free setup (~2 min):
// 1. Create a free project at https://supabase.com
// 2. Go to Project Settings -> API
// 3. Paste your Project URL and anon/publishable key below.
const JAM_CONFIG = {
  supabaseUrl: 'https://njxzrmzaqtcqtubqjycl.supabase.co',
  supabaseKey: 'sb_publishable_0sGRhNtiY1xfJUxDGew8vA_RJiWCw8f',
}

;(() => {
  const NICK_KEY = 'relaxify-jam-nick'
  const ID_KEY = 'relaxify-jam-id'
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm'
  const DRIFT_SEC = 1.5

  let client = null
  let channel = null
  let roomCode = ''
  let hostId = ''
  let members = []
  let applyingRemote = false
  let lastBroadcastKey = ''
  let lastTrackSourceId = ''
  let pendingJoinCode = new URLSearchParams(location.search).get('jam') || ''

  const clientId = (() => {
    let saved = localStorage.getItem(ID_KEY)
    if (!saved) {
      saved = crypto.randomUUID()
      localStorage.setItem(ID_KEY, saved)
    }
    return saved
  })()

  const getNick = () => localStorage.getItem(NICK_KEY) || ''
  const setNick = (name) => localStorage.setItem(NICK_KEY, String(name || '').trim().slice(0, 24) || 'Listener')

  function makeCode(len = 10) {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789'
    const bytes = new Uint8Array(len)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => chars[b % chars.length]).join('')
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
      realtime: { params: { eventsPerSecond: 10 } },
    })
    return client
  }

  function currentTrackMeta() {
    if (!song || !songs[song]) return null
    const s = songs[song]
    if (s.local) return null
    if (!isSaavn(s)) return null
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
    return {
      hostId: hostId || clientId,
      senderId: clientId,
      track,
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
    const key = `${payload.track.sourceId}|${payload.playing}|${Math.floor(payload.positionSec)}`
    if (!force && key === lastBroadcastKey) return
    lastBroadcastKey = key
    channel.send({ type: 'broadcast', event: 'sync', payload })
  }

  async function applyRemoteSync(payload) {
    if (!payload || payload.senderId === clientId || !payload.track) return
    hostId = payload.hostId || hostId
    const t = payload.track
    const targetSec = Math.max(
      0,
      (Number(payload.positionSec) || 0) + (payload.playing ? (Date.now() - (Number(payload.updatedAt) || Date.now())) / 1000 : 0),
    )

    applyingRemote = true
    try {
      const sameSong = song && songs[song]?.sourceId === t.sourceId
      if (!sameSong) {
        const localKey = upsertRelease({
          id: t.sourceId,
          title: t.title,
          artist: t.artist,
          album: t.album,
          duration: t.duration,
          cover: t.cover,
          link: t.permalink,
        })
        lastTrackSourceId = t.sourceId
        await play(localKey, [localKey], false, '', true)
      }

      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        const clamped = Math.min(targetSec, Math.max(0, audio.duration - 0.5))
        if (Math.abs(audio.currentTime - clamped) > DRIFT_SEC) audio.currentTime = clamped
      } else if (targetSec > DRIFT_SEC) {
        const onMeta = () => {
          audio.removeEventListener('loadedmetadata', onMeta)
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            audio.currentTime = Math.min(targetSec, Math.max(0, audio.duration - 0.5))
          }
        }
        audio.addEventListener('loadedmetadata', onMeta)
      }

      if (payload.playing && audio.paused) {
        await audio.play().catch(() => notify('Tap play to sync with the Jam.'))
      } else if (!payload.playing && !audio.paused) {
        audio.pause()
      }
      renderBar()
    } finally {
      setTimeout(() => { applyingRemote = false }, 400)
    }
  }

  function refreshMembers() {
    if (!channel) { members = []; return }
    const stateMap = channel.presenceState()
    const list = []
    for (const entries of Object.values(stateMap)) {
      for (const e of entries) list.push({ id: e.id, name: e.name || 'Listener', joinedAt: e.joinedAt || 0 })
    }
    list.sort((a, b) => a.joinedAt - b.joinedAt)
    members = list
    if (members.length && !members.some((m) => m.id === hostId)) {
      hostId = members[0].id
    }
    renderBar()
  }

  async function joinRoom(code, isHost = false) {
    if (!isConfigured()) return showSetupModal()
    const nick = getNick() || 'Listener'
    await leaveRoom(false)
    roomCode = code
    hostId = isHost ? clientId : ''
    setUrlRoom(code)
    notify(isHost ? 'Starting Jam...' : 'Joining Jam...')

    try {
      const sb = await ensureClient()
      channel = sb.channel(`relaxify-jam:${code}`, {
        config: { broadcast: { self: false }, presence: { key: clientId } },
      })

      channel
        .on('broadcast', { event: 'sync' }, ({ payload }) => applyRemoteSync(payload))
        .on('broadcast', { event: 'request_sync' }, ({ payload }) => {
          if (payload?.senderId !== clientId && hostId === clientId && currentTrackMeta()) {
            broadcastSync(true)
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

      if (isHost) {
        if (currentTrackMeta()) broadcastSync(true)
        showShareModal()
      } else {
        channel.send({ type: 'broadcast', event: 'request_sync', payload: { senderId: clientId } })
        notify('Joined Jam!')
      }
      renderBar()
    } catch (e) {
      notify(e?.message || 'Could not join Jam.')
      await leaveRoom(false)
    }
  }

  async function leaveRoom(toast = true) {
    if (channel) {
      try { await channel.untrack() } catch {}
      try { await client?.removeChannel(channel) } catch {}
      channel = null
    }
    roomCode = ''
    hostId = ''
    members = []
    lastBroadcastKey = ''
    setUrlRoom('')
    renderBar()
    if (toast) notify('Left Jam.')
  }

  function ensureBar() {
    let bar = document.getElementById('jam-bar')
    if (!bar) {
      bar = document.createElement('div')
      bar.id = 'jam-bar'
      bar.hidden = true
      document.body.appendChild(bar)
    }
    return bar
  }

  function renderBar() {
    const bar = ensureBar()
    if (!roomCode || !channel) {
      bar.hidden = true
      bar.innerHTML = ''
      return
    }
    const names = members.map((m) => esc(m.name)).join(', ') || esc(getNick() || 'You')
    bar.hidden = false
    bar.innerHTML =
      `<span class="jam-dot"></span>` +
      `<span class="jam-info"><b>Jam · ${members.length || 1} listening</b><small>${names}</small></span>` +
      `<button class="pill" data-jam="share">Share</button>` +
      `<button class="pill jam-leave" data-jam="leave">Leave</button>`
  }

  function injectHeaderBtn() {
    const header = document.querySelector('main header')
    if (!header || header.querySelector('[data-jam="open"]')) return
    const b = document.createElement('button')
    b.className = 'round' + (roomCode ? ' active' : '')
    b.setAttribute('data-jam', 'open')
    b.setAttribute('aria-label', roomCode ? 'Jam session' : 'Start Jam')
    b.title = roomCode ? 'Jam session' : 'Start Jam'
    b.innerHTML = icon('users') || icon('radio') || 'J'
    header.appendChild(b)
  }

  function showSetupModal() {
    modal.innerHTML =
      `<h3>Connect free Supabase for Jam</h3>` +
      `<p>Paste your free Supabase <b>Project URL</b> and <b>anon key</b> into <code>JAM_CONFIG</code> at the top of <code>scripts/jam.js</code>, then push and redeploy.</p>` +
      `<p><small>No login or database tables needed — Jam uses Supabase Realtime Broadcast &amp; Presence.</small></p>` +
      `<div class="jam-actions"><button class="primary" data-jam="close">Got it</button></div>`
    modal.showModal()
  }

  function showStartOrJoinModal(inviteCode = '') {
    const existing = getNick()
    const isJoin = Boolean(inviteCode)
    modal.innerHTML =
      `<h3>${isJoin ? 'Join Jam session' : 'Start a Jam'}</h3>` +
      `<p>${isJoin ? 'Listen in sync with your friend until either of you leaves.' : 'Create a shareable link so you and your friend listen to the same songs in sync.'}</p>` +
      `<input type="text" id="jam-nick" maxlength="24" placeholder="Your display name" value="${esc(existing)}" />` +
      `<div class="jam-actions">` +
      `<button class="pill" data-jam="close">Cancel</button>` +
      `<button class="primary" data-jam="${isJoin ? 'confirm-join' : 'confirm-start'}" data-code="${esc(inviteCode)}">${isJoin ? 'Join Jam' : 'Create link'}</button>` +
      `</div>`
    modal.showModal()
    setTimeout(() => document.getElementById('jam-nick')?.focus(), 50)
  }

  function showShareModal() {
    const link = roomLink()
    modal.innerHTML =
      `<h3>Jam link ready</h3>` +
      `<p>Share this link with your friend — no sign-in needed.</p>` +
      `<input type="text" readonly id="jam-link" value="${esc(link)}" />` +
      `<div class="jam-actions">` +
      `<button class="pill" data-jam="copy">Copy link</button>` +
      (navigator.share ? `<button class="primary" data-jam="native-share">Share</button>` : `<button class="primary" data-jam="close">Done</button>`) +
      `</div>`
    modal.showModal()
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

  // Listen to audio events without overwriting app.js or features.js handlers
  audio.addEventListener('play', () => broadcastSync(true))
  audio.addEventListener('pause', () => broadcastSync(true))
  audio.addEventListener('seeked', () => broadcastSync(true))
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
    if (action === 'close') { modal.close(); return }
    if (action === 'open') {
      if (roomCode && channel) showShareModal()
      else if (!isConfigured()) showSetupModal()
      else showStartOrJoinModal()
      return
    }
    if (action === 'share') { showShareModal(); return }
    if (action === 'leave') { await leaveRoom(true); return }
    if (action === 'copy') { await copyLink(); return }
    if (action === 'native-share') {
      try { await navigator.share({ title: 'Join my relaxify Jam', url: roomLink() }) } catch {}
      modal.close()
      return
    }
    if (action === 'confirm-start' || action === 'confirm-join') {
      const nickInput = document.getElementById('jam-nick')
      setNick(nickInput?.value || 'Listener')
      const code = el.getAttribute('data-code') || makeCode()
      modal.close()
      // Unlock audio element on direct user gesture for autoplay reliability
      audio.muted = false
      await joinRoom(code, action === 'confirm-start')
    }
  })

  // Inject the header Jam button whenever render() runs
  const prevRender = render
  render = function () {
    prevRender()
    injectHeaderBtn()
  }
  injectHeaderBtn()

  // Auto-prompt when opening a ?jam=<code> link
  if (pendingJoinCode && /^[a-z0-9]{4,24}$/i.test(pendingJoinCode)) {
    setTimeout(() => {
      if (!isConfigured()) showSetupModal()
      else showStartOrJoinModal(pendingJoinCode)
    }, 300)
  }

  window.addEventListener('beforeunload', () => {
    if (channel) { try { channel.untrack() } catch {} }
  })
})()
