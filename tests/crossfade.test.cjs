const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const settle = () => new Promise(resolve => setImmediate(resolve))

// Drive the production scripts with a deterministic clock and no network.
function player({ locked = false, store = new Map() } = {}) {
  const timers = new Set(), handlers = {}, decks = [], ramps = []
  class Audio extends EventTarget {
    constructor() { super(); decks.push(this) }
    paused = true
    readyState = 4
    duration = 100
    playbackRate = 1
    currentTime = 0
    get volume() { return this.level ?? 1 }
    set volume(v) { if (!locked) this.level = v }
    async play() {
      if (this.blocked) throw Error('Playback blocked')
      this.paused = false
      for (const type of ['play', 'playing']) this.dispatchEvent(new Event(type))
    }
    pause() {
      if (!this.paused) {
        this.paused = true
        this.dispatchEvent(new Event('pause'))
      }
    }
    removeAttribute() { this.src = '' }
    load() { this.currentTime = 0 }
  }
  class AudioContext {
    state = 'running'
    currentTime = 5
    createMediaElementSource() { return { connect() {} } }
    createGain() {
      return { connect() {}, gain: {
        cancelScheduledValues() {}, setValueAtTime() {},
        linearRampToValueAtTime: (to, at) => ramps.push([to, at]),
      } }
    }
  }
  const original = new Audio()
  const doc = new EventTarget()
  doc.closest = () => null
  const elements = new Map([['#audio',original]])
  doc.createElement = () => Object.assign(new EventTarget(), {
    append() {}, content: 'test', insertAdjacentHTML(_, html) { this.innerHTML += html },
  })
  doc.querySelector = s => {
    if (s === '#catalog') return null
    if (!elements.has(s)) elements.set(s, doc.createElement())
    return elements.get(s)
  }
  doc.querySelectorAll = () => []
  const context = vm.createContext({
    document: doc, window: Object.assign(new EventTarget(), { AudioContext }),
    Audio, Event, URLSearchParams, crypto, clearTimeout, icons: {},
    setInterval(fn) { timers.add(fn); return fn }, clearInterval(fn) { timers.delete(fn) },
    location: { origin: 'https://example.org' },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v) },
    indexedDB: { open: () => ({}) },
    navigator: { mediaSession: { setActionHandler(k, fn) { handlers[k] = fn } } },
    MediaMetadata: class {},
  })
  const run = code => vm.runInContext(code, context)
  for (const file of ['app','crossfade','features','updates','jam'])
    run(fs.readFileSync('scripts/' + file + '.js','utf8'))
  const settings = () => {
    run("view='settings';render()")
    return doc.querySelector('main').innerHTML.match(/id="fade">(.+?)<\/select>/)[1]
  }
  const change = value => {
    const e = new Event('change')
    Object.defineProperty(e,'target',{value:{id:'fade',value:String(value),dataset:{}}})
    doc.dispatchEvent(e)
  }
  const start = async () => {
    doc.dispatchEvent(new Event('click'))
    await run(`
      render = player = tick = () => {};
      resolveStream = async id => 'mock:' + id;
      for(const id of ['a','b','c']) songs[id] = {title:id,provider:'JioSaavn',sourceId:id};
      play('a',['a','b','c']);
    `)
  }
  const at = async time => {
    const deck = run('audio')
    deck.currentTime = time
    deck.dispatchEvent(new Event('timeupdate'))
    await settle()
  }
  return {run,settings,change,start,at,decks,handlers,ramps,tick:()=>timers.forEach(fn=>fn())}
}

test('settings default to four seconds and persist Off and 12 seconds', () => {
  const store = new Map()
  const p = player({store})
  assert.match(p.settings(), /value="4" selected>4 seconds/)
  assert.equal(p.settings().match(/<option/g).length, 13)
  for (const n of [0, 12]) {
    p.change(n)
    assert.equal(player({store}).run('crossfade.seconds()'),n)
  }
})

test('overlap changes tracks once, ramps volumes, and retains media controls', async () => {
  const p = player()
  await p.start()
  await p.at(91)
  assert.equal(p.decks[1].src,'mock:b')
  assert.equal(p.run('song'),'a')
  await p.at(96)
  assert.equal(p.run('song'),'b')
  const [tail,active] = p.decks
  assert.equal(active.volume,0)
  tail.currentTime = 98
  p.tick()
  assert.deepEqual([tail.volume,active.volume],[0.5,0.5])
  tail.dispatchEvent(new Event('ended'))
  assert.equal(p.run('song'),'b')
  p.handlers.pause()
  assert.ok(active.paused && tail.paused)
  assert.equal(active.volume,1)
  await p.handlers.play()
  p.handlers.previoustrack()
  await settle()
  assert.equal(p.run('song'),'a')
  assert.equal(p.run('state.counts.b'),1)
})

test('custom duration, repeat cycle and reuse of both decks',async () => {
  const p = player()
  p.change(8)
  await p.start()
  for (const key of ['b','c','a']) {
    p.run('state.repeat=1')
    const tail = p.run('audio')
    await p.at(87)
    await p.at(92)
    assert.equal(p.run('song'),key)
    tail.currentTime=100
    p.tick()
    assert.equal(p.run('audio.volume'),1)
    assert.equal(tail.paused,true)
  }
})

test('Off, repeat one, Jam and a changed queue prevent an unwanted switch',async () => {
  for (const code of ['crossfade.setSeconds(0)','state.repeat=2','crossfade.setJam(true)','queue.pop();queue.pop()']) {
    const p=player()
    await p.start()
    await p.at(92)
    p.run(code)
    await p.at(96)
    await p.at(97)
    assert.equal(p.run('song'),'a')
    assert.equal(p.run('audio.volume'),1)
  }
})

test('blocked standby leaves the current song audible until normal advance',async () => {
  const p=player()
  await p.start()
  await p.at(92)
  p.decks[1].blocked=true
  await p.at(96)
  assert.equal(p.run('song'),'a')
  assert.equal(p.run('audio.volume'),1)
  p.decks[0].dispatchEvent(new Event('ended'))
  await settle()
  assert.equal(p.run('song'),'b')
})

test('read-only volume uses Web Audio ramps and falls back if a stream fails',async () => {
  const p=player({locked:true})
  await p.start()
  await p.at(92)
  await p.at(96)
  assert.deepEqual(p.ramps,[[0,9],[1,9]])
  p.run("audio.dispatchEvent(new Event('error'))")
  assert.equal(p.run('audio'),p.decks[0])
  assert.equal(p.run('audio.src'),'mock:b')
  assert.equal(p.run('audio.paused'),false)
})

test('seeking, turning Off and skipping release the outgoing track',async () => {
  for (const code of ["audio.dispatchEvent(new Event('seeking'))","crossfade.setSeconds(0)","step(1)"]) {
    const p=player()
    await p.start()
    await p.at(91)
    await p.at(96)
    p.run(code)
    await settle()
    assert.equal(p.decks[0].paused,true)
    assert.equal(p.run('audio.volume'),1)
    assert.equal(p.run('song'),code==='step(1)'?'c':'b')
  }
})

test('waiting for the next stream never fades out the current song',async () => {
  const p=player()
  await p.start()
  p.run('resolveStream = () => new Promise(() => {})')
  await p.at(92)
  await p.at(97)
  assert.equal(p.run('song'),'a')
  assert.equal(p.run('audio.volume'),1)
  assert.equal(p.run('audio.paused'),false)
})

test('shuffle respects play-next history and the album boundary',async () => {
  const p=player()
  await p.start()
  p.run("state.shuffle=true;navigation.album=true;navigation.future=['c']")
  for(const key of ['c','b','b']) {
    const tail=p.run('audio')
    await p.at(92)
    await p.at(96)
    assert.equal(p.run('song'),key)
    tail.currentTime=100
    p.tick()
  }
  assert.equal(p.run('state.counts.b'),1)
})
