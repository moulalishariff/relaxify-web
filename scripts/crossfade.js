'use strict'

// Keep a single queue and a single set of transport controls. The standby
// player is silent and has no app listeners until play() actually succeeds.
crossfade = (() => {
  const original = audio
  const spare = new Audio()
  let nativeVolume = false
  try {
    spare.volume = 0.5
    nativeVolume = spare.volume === 0.5
    spare.volume = 1
  } catch { /* Hardware volume only. */ }
  const gains = new Map()
  let context, decks, pending, mix, failedSerial, jam = false, disabled = false

  function seconds() {
    const value = state.extras?.fade
    return Number.isInteger(value) && value >= 0 && value <= 12 ? value : 4
  }

  // On devices with hardware-only media volume, use Web Audio gain nodes.
  // Always keep the original element outside the graph for non-CORS streams.
  function unlock() {
    if (nativeVolume || disabled || jam || !seconds()) return
    try {
      if (!context) {
        context = new (window.AudioContext || window.webkitAudioContext)()
        decks = [spare, new Audio()]
        for (const deck of decks) {
          deck.crossOrigin = 'anonymous'
          const node = context.createGain()
          context.createMediaElementSource(deck).connect(node)
          node.connect(context.destination)
          gains.set(deck, node.gain)
        }
      }
      if (context.state !== 'running') context.resume().catch(() => {})
    } catch {
      disabled = true
    }
  }
  function level(deck, value) {
    const gain = gains.get(deck)
    if (gain) {
      gain.cancelScheduledValues(context.currentTime)
      gain.setValueAtTime(value, context.currentTime)
    } else if (nativeVolume) deck.volume = value
  }

  function release(deck) {
    deck.pause()
    deck.removeAttribute('src')
    deck.load()
  }

  function cancel() {
    if (pending) {
      const deck = pending.deck
      pending = null
      if (deck) release(deck)
    }
    if (!mix) return
    const { tail, timer, volume } = mix
    mix = null
    clearInterval(timer)
    release(tail)
    level(audio, volume)
  }

  function selectDeck() {
    if (nativeVolume) return
    const graph = !jam && !disabled && seconds() && context?.state === 'running'
    const next = graph ? (gains.has(audio) ? audio : decks[0]) : original
    if (next !== audio) {
      const old = audio
      activateAudio(next)
      release(old)
    }
    level(audio, 1)
  }

  // If the host disallows cross-origin mixing, retry normal playback once.
  function recover() {
    if (!gains.has(audio)) return false
    const src = audio.src, position = audio.currentTime
    const resume = !audio.paused || (audio.error && audio.readyState === 0)
    disabled = true
    cancel()
    selectDeck()
    audio.src = src
    if (position > 0) audio.currentTime = position
    if (resume) audio.play().catch(() => notify('Tap play to continue.'))
    return true
  }

  function eligible() {
    return seconds() && !disabled && !jam && !pendingActions && !audio.paused &&
      !audio.ended && !audio.seeking && !audio.muted && !audio.webkitCurrentPlaybackTargetIsWireless &&
      !audio.sinkId && audio.playbackRate === 1 && state.repeat !== 2 &&
      Number.isFinite(audio.duration) && audio.duration > 2 &&
      (nativeVolume || (gains.has(audio) && context.state === 'running'))
  }

  // Invalidate a preload if the user changes the queue, shuffle or repeat.
  function signature() {
    return JSON.stringify([serial, qi, queue, state.repeat, state.shuffle,
      navigation.album, navigation.future, navigation.visited])
  }

  function fail(job) {
    if (pending !== job) return
    failedSerial = serial
    cancel()
  }

  async function prepare(job) {
    try {
      const src = await resolveStream(songs[job.key].sourceId)
      if (pending !== job) return
      const deck = job.deck = nativeVolume
        ? (audio === original ? spare : original)
        : decks.find(d => d !== audio)
      level(deck, 0)
      deck.preload = 'auto'
      deck.src = src
    } catch { fail(job) }
  }

  function ramp(tail, duration, volume) {
    const start = tail.currentTime
    if (gains.has(audio)) {
      const now = context.currentTime
      for (const [deck, from, to] of [[tail, 1, 0], [audio, 0, 1]]) {
        const gain = gains.get(deck)
        gain.cancelScheduledValues(now)
        gain.setValueAtTime(from, now)
        gain.linearRampToValueAtTime(to, now + duration)
      }
    }
    const advance = () => {
      if (mix?.tail !== tail) return
      const t = Math.min(1, Math.max(0, (tail.currentTime - start) / duration))
      if (t >= 1 || tail.ended || tail.paused || audio.paused || tail.error ||
          audio.currentTime >= duration + 0.5) return cancel()
      if (nativeVolume) {
        tail.volume = volume * (1 - t)
        audio.volume = volume * t
      }
    }
    mix = { tail, timer: setInterval(advance, 40), volume, advance }
  }

  async function begin(job) {
    job.starting = true
    try { await job.deck.play() } catch { return fail(job) }
    if (pending !== job) return
    const remaining = audio.duration - audio.currentTime
    if (!eligible() || signature() !== job.signature || remaining < 0.15 ||
        !Number.isFinite(job.deck.duration) || job.deck.duration <= 0 ||
        job.deck.paused || job.deck.error) return cancel()

    const tail = audio
    pending = null
    activateAudio(job.deck)
    ramp(tail, Math.min(seconds(), remaining, audio.duration / 2), nativeVolume ? tail.volume : 1)
    serial++
    setCurrent(job.key, queue, false, 'forward')
    // Replay the lifecycle missed while the incoming deck was still private.
    for (const name of ['loadstart', 'loadedmetadata', 'play', 'playing'])
      audio.dispatchEvent(new Event(name))
  }

  function update() {
    if (mix) {
      // timeupdate can keep firing when the browser throttles background timers.
      mix.advance()
      return
    }
    const remaining = audio.duration - audio.currentTime
    if (!eligible() || remaining > seconds() + 6 || failedSerial === serial) return cancel()
    const stamp = signature()
    if (pending && stamp !== pending.signature) cancel()
    if (!pending) {
      const key = nextTrack()
      if (!key || key === song || !canPlay(key)) return
      pending = { key, signature: stamp }
      prepare(pending)
      return
    }
    const deck = pending.deck
    if (deck?.error) return fail(pending)
    if (!deck || pending.starting) return
    // Some mobile browsers defer buffering until play() is called. The
    // outgoing song stays at full volume until that promise resolves.
    const limit = Number.isFinite(deck.duration) ? deck.duration / 2 : seconds()
    if (remaining <= Math.min(seconds(), audio.duration / 2, limit) && remaining > 0.25)
      begin(pending)
  }

  onAudio('timeupdate', update)
  for (const event of ['seeking', 'pause', 'ended', 'error']) onAudio(event, cancel)
  return {
    seconds, cancel, selectDeck, recover, unlock,
    setSeconds(value) {
      cancel()
      state.extras.fade = value
      unlock()
    },
    setJam(active) {
      jam = active
      if (jam) cancel()
    },
  }
})()
