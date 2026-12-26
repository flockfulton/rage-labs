const frame = document.querySelector('.js-frame')
const WHEEL_PAUSE = 250 // ms without scrolling before the wall takes over
let ww = frame.clientWidth
let wh = frame.clientHeight

const isFirefox = navigator.userAgent.indexOf('Firefox') > -1
const isWindows = navigator.appVersion.indexOf("Win") != -1

const mouseMultiplier = .6
const firefoxMultiplier = 20

const multipliers = {
	mouse: isWindows ? mouseMultiplier * 2 : mouseMultiplier,
	firefox: isWindows ? firefoxMultiplier * 2 : firefoxMultiplier
}

const MIN_SIZE = 0.6  // card size far from the center (1 = full size)
const FOCUS = 1.6     // how wide the focused area is, in cards
const PAD = 0.93      // share of its slot a card fills (lower = bigger gaps)
const MIN_LIGHT = 0.55 // brightness far from the center

const WHEEL_EASE = 0.12 // how gently a wheel click builds up (lower = gentler)
const SMOKE = 1       // cloudy edges on the wall pictures (1 = on, 0 = off)
const THROW = 0.35     // how much of the glide after release is kept (0 = none, 1 = full)
const TILT_ANGLE = 5   // how far (degrees) a card tips under the mouse
const TILT_DEPTH = 1200 // perspective: lower = stronger 3D look
const GLARE = 0.07     // strength of the light spot under the mouse (0 = off)
const LIFT = 0.01      // how much a card grows under the mouse (0.04 = 4%)

const IDLE_DIM = 0.75 // brightness of cards before the mouse is on them (1 = no dimming)
const canHover = matchMedia('(hover: hover)').matches // phones have no hover, so no dimming there
const LIGHT_SHIFT = 0.35 // how far the light moves away from the mouse (0 = stays centered)

// where the real mouse is (touch is ignored)
const pointer = { x: 0, y: 0, inside: false, down: false, local: null }
const trackPointer = (e) => {
	if (e.pointerType !== 'mouse') return
	pointer.x = e.clientX
	pointer.y = e.clientY
	pointer.down = e.buttons > 0
	pointer.inside = true
}
;['pointermove', 'pointerdown', 'pointerup'].forEach(type =>
	window.addEventListener(type, trackPointer, { capture: true, passive: true }))
document.documentElement.addEventListener('pointerleave', () => { pointer.inside = false })
const TILE_RADIUS = 4 // px, subtle rounded corners
const STAGGER = 0.1   // depth step between columns (vertical) and rows (horizontal)

/** LIGHTBOX **/
const lightbox = document.querySelector('.js-lightbox')
const lbImg = document.querySelector('.js-lb-img')
const lbTitle = document.querySelector('.js-lb-title')
const lbDesc = document.querySelector('.js-lb-desc')
const lbCta = document.querySelector('.js-lb-cta')

function openLightbox(el) {
	const { src, title, desc } = el.dataset
	const message = `hey rage, i want you to help me do something like this: ${title}. ${desc} Image: ${src}`

	lbImg.src = src
	lbTitle.textContent = title
	lbDesc.textContent = desc
	lbCta.href = `#contact?message=${encodeURIComponent(message)}`
	lightbox.hidden = false
}

function closeLightbox() {
	lightbox.hidden = true
}

document.querySelector('.js-close').addEventListener('click', closeLightbox)

let pressedOutside = false
lightbox.addEventListener('pointerdown', (e) => {
	pressedOutside = e.target === lightbox
})
lightbox.addEventListener('click', (e) => {
	if (pressedOutside && e.target === lightbox) closeLightbox()
	pressedOutside = false
})
window.addEventListener('keydown', (e) => {
	if (e.key === 'Escape') closeLightbox()
})

/** FILL **/
// on tall screens (phones) add more rows of the same tiles, so the wall covers the whole screen
function fillGrid() {
	const grid = document.querySelector('.js-grid')
	const tiles = [...grid.children]

	for (let n = 0; n < 20 && (grid.offsetHeight < wh * 1.5 || (grid.children.length / 5) % 2); n++) {
		tiles.forEach(tile => grid.appendChild(tile.cloneNode(true)))
	}
}

/** CORE **/
class Core {

	constructor() {
		this.tx = 0
		this.ty = 0
		this.cx = 0
		this.cy = 0

		this.diff = 0

		this.wheel = { x: 0, y: 0 }
		this.pending = { x: 0, y: 0 } // wheel movement not applied yet
		this.max = { x: 0, y: 0 }


		this.raycaster = new THREE.Raycaster()

		this.el = document.querySelector('.js-grid')

		/** GL specifics **/
		this.scene = new THREE.Scene()

		this.camera = new THREE.OrthographicCamera(
			ww / -2, ww / 2, wh / 2, wh / -2, 1, 1000
		)
		this.camera.lookAt(this.scene.position)
		this.camera.position.z = 1

		this.renderer = new THREE.WebGLRenderer({ antialias: true })
		this.renderer.setSize(ww, wh)
		this.renderer.setPixelRatio(
			gsap.utils.clamp(1, 1.5, window.devicePixelRatio)
		)

		frame.appendChild(this.renderer.domElement)
		/** Gl specifics end **/

		fillGrid()
		this.addPlanes()
		this.addEvents()
		this.resize()
	}

	addEvents() {
		gsap.ticker.add(this.tick)

		this.addDrag()
		// the wheel belongs to whatever it started on, until it pauses
		let lastWheel = -Infinity
		let wallOwns = false
		window.addEventListener('wheel', (e) => {
			if (e.timeStamp - lastWheel > WHEEL_PAUSE) wallOwns = frame.contains(e.target)
			lastWheel = e.timeStamp
		}, { capture: true, passive: true })

		frame.addEventListener('wheel', (e) => {
			// page scroll passing through, or Ctrl + scroll (zoom): leave it to the browser
			if (!wallOwns || e.ctrlKey) return
			e.preventDefault()
			this.onWheel(e)
		}, { passive: false })
		window.addEventListener('resize', this.onResize)
	}

	// Draggable moves an invisible box; the wall copies its movement
	addDrag() {
		gsap.registerPlugin(Draggable, InertiaPlugin)

		const proxy = document.createElement('div')
		proxy.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden'
		document.body.appendChild(proxy)

		const core = this
		let start

		const follow = function () {
			core.tx = start.tx + (this.x - start.x) * 2.5
			core.ty = start.ty - (this.y - start.y) * 2.5
		}

		Draggable.create(proxy, {
			type: 'x,y',
			trigger: this.el,
			minimumMovement: 8,
			inertia: true,
			minDuration: 0.2,
			maxDuration: 0.5, // longer = softer stop
			onPress() {
				// a press that stops a throw should not open a picture
				const throwing = !!(this.tween && this.tween.isActive())
				start = { x: this.x, y: this.y, tx: core.tx, ty: core.ty, throwing }
			},
			onDragStart() {
				// start counting from here, so the wall does not jump by the tap allowance
				start.x = this.x
				start.y = this.y
			},
			onDrag() {
				// remember where the finger is: the glide starts from here
				start.release = { x: this.x, y: this.y }
				follow.call(this)
			},
			onThrowUpdate() {
				if (!start.release) return
				// keep only part of the glide
				const x = start.release.x + (this.x - start.release.x) * THROW
				const y = start.release.y + (this.y - start.release.y) * THROW
				follow.call({ x, y })
			},
			onClick() {
				if (start.throwing || !lightbox.hidden) return
				const box = frame.getBoundingClientRect()
				core.pickPlane(this.pointerX - window.pageXOffset - box.left, this.pointerY - window.pageYOffset - box.top)
			}
		})
	}

	addPlanes() {
		const planes = [...document.querySelectorAll('.js-plane')]

		this.planes = planes.map((el, i) => {
			const plane = new Plane()
			plane.init(el, i)

			this.scene.add(plane)

			return plane
		})
	}

	tick = () => {
		// feed the wheel in a bit at a time, so it speeds up like a drag
		const stepX = this.pending.x * WHEEL_EASE
		const stepY = this.pending.y * WHEEL_EASE
		this.tx += stepX
		this.ty += stepY
		this.pending.x -= stepX
		this.pending.y -= stepY

		const xDiff = this.tx - this.cx
		const yDiff = this.ty - this.cy

		this.cx += xDiff * 0.085
		this.cx = Math.round(this.cx * 100) / 100

		this.cy += yDiff * 0.085
		this.cy = Math.round(this.cy * 100) / 100

		this.diff = Math.max(
			Math.abs(yDiff * 0.0001),
			Math.abs(xDiff * 0.0001)
		)

		// mouse position measured from the middle of the box; checked every frame,
		// so it also works while the page scrolls under a still mouse
		const box = frame.getBoundingClientRect()
		pointer.local = pointer.inside && !pointer.down && lightbox.hidden
			? { x: pointer.x - box.left - ww / 2, y: wh / 2 - (pointer.y - box.top) }
			: null

		this.planes.length
			&& this.planes.forEach(plane =>
				plane.update(this.cx, this.cy, this.max, this.diff))

		this.renderer.render(this.scene, this.camera)
	}

	pickPlane(clientX, clientY) {
		const ndc = new THREE.Vector2(
			(clientX / ww) * 2 - 1,
			-(clientY / wh) * 2 + 1
		)

		this.raycaster.setFromCamera(ndc, this.camera)

		const hits = this.raycaster.intersectObjects(
			this.planes.map(plane => plane.mesh), false
		)

		if (hits.length) openLightbox(hits[0].object.userData.plane.el)
	}

	onWheel = (e) => {
		const { mouse, firefox } = multipliers

		this.wheel.x = e.wheelDeltaX || e.deltaX * -1
		this.wheel.y = e.wheelDeltaY || e.deltaY * -1

		if (isFirefox && e.deltaMode === 1) {
			this.wheel.x *= firefox
			this.wheel.y *= firefox
		}

		this.wheel.y *= mouse
		this.wheel.x *= mouse

		this.pending.x += this.wheel.x
		this.pending.y -= this.wheel.y
	}

	onResize = () => {
		ww = frame.clientWidth
		wh = frame.clientHeight

		this.renderer.setSize(ww, wh)

		this.camera.left = ww / -2
		this.camera.right = ww / 2
		this.camera.top = wh / 2
		this.camera.bottom = wh / -2
		this.camera.updateProjectionMatrix()

		this.resize()
		this.planes.forEach(plane => plane.resize())
	}

	resize = () => {
		// one repeat of the wall includes the gap after the last card
		const gap = parseFloat(getComputedStyle(this.el).columnGap) || 0
		this.max.x = this.el.scrollWidth + gap
		this.max.y = this.el.scrollHeight + gap
	}
}

/** PLANE **/
const loader = new THREE.TextureLoader()

const vertexShader = `
precision mediump float;

uniform float u_diff;
uniform vec2 u_tilt;  // rotation in radians: left/right, up/down
uniform vec2 u_card;  // card size in px
uniform float u_depth;

varying vec2 vUv;

void main(){
  vec3 pos = position;

  pos.y *= 1. - u_diff;
  pos.x *= 1. - u_diff;

  vUv = uv;

  // credit card tilt: turn the card in 3D, then add perspective
  vec3 p = vec3(pos.xy * u_card, 0.);
  p = vec3(p.x * cos(u_tilt.x), p.y, -p.x * sin(u_tilt.x));
  p = vec3(p.x, p.y * cos(u_tilt.y) - p.z * sin(u_tilt.y), p.y * sin(u_tilt.y) + p.z * cos(u_tilt.y));
  float w = (u_depth - p.z) / u_depth;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(p.xy / u_card, 0., 1.);
  gl_Position.z *= w;
  gl_Position.w = w;
}
`

const fragmentShader = `
precision highp float; // phones need this for the smoke pattern

uniform vec2 u_res;
uniform vec2 u_size;
uniform float u_radius;
uniform float u_dim;
uniform float u_hover;  // 0 = not hovered, 1 = hovered
uniform vec2 u_point;   // mouse position on the card, 0 to 1
uniform float u_glare;
uniform float u_smoke;
uniform float u_seed;   // gives every card its own cloud shape

uniform sampler2D u_texture;

vec2 cover(vec2 screenSize, vec2 imageSize, vec2 uv) {
  float screenRatio = screenSize.x / screenSize.y;
  float imageRatio = imageSize.x / imageSize.y;

  vec2 newSize = screenRatio < imageRatio
      ? vec2(imageSize.x * (screenSize.y / imageSize.y), screenSize.y)
      : vec2(screenSize.x, imageSize.y * (screenSize.x / imageSize.x));
  vec2 newOffset = (screenRatio < imageRatio
      ? vec2((newSize.x - screenSize.x) / 2.0, 0.0)
      : vec2(0.0, (newSize.y - screenSize.y) / 2.0)) / newSize;

  return uv * screenSize / newSize + newOffset;
}

varying vec2 vUv;

// soft random pattern, 0 to 1
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cloud(vec2 p) {
  return 0.57 * noise(p) + 0.29 * noise(p * 2.1) + 0.14 * noise(p * 4.3);
}

void main() {
    vec2 uvCover = cover(u_res, u_size, vUv);
    vec4 texel = texture2D(u_texture, uvCover);

    // rounded corners: distance from this pixel to a rounded rectangle
    vec2 p = (vUv - 0.5) * u_res;
    vec2 q = abs(p) - (u_res * 0.5 - u_radius);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_radius;
    float edge = 1.0 - smoothstep(-0.5, 0.5, d);

    // glare: a soft light spot that follows the mouse
    float shine = smoothstep(0.75, 0.0, length((vUv - u_point) * vec2(u_res.x / u_res.y, 1.0)));
    vec3 color = texel.rgb * u_dim + u_glare * u_hover * shine;

    // smoke: fade the edge out unevenly; always fully clear at the card's border
    float size = min(u_res.x, u_res.y);
    vec2 at = vUv * vec2(u_res.x / u_res.y, 1.0) * 4.0 + u_seed;
    vec2 rq = abs(p) - (u_res * 0.5 - 0.35 * size); // very round corners for the smoke shape
    float rd = length(max(rq, 0.0)) + min(max(rq.x, rq.y), 0.0) - 0.35 * size;
    float wisp = 1.0 - smoothstep(-0.22 * size, 0.0, rd + cloud(at) * 0.2 * size);
    edge = mix(edge, wisp, u_smoke);

    gl_FragColor = vec4(color, texel.a * edge);
}
`

const geometry = new THREE.PlaneBufferGeometry(1, 1, 1, 1)
const material = new THREE.ShaderMaterial({
	fragmentShader,
	vertexShader,
})

class Plane extends THREE.Object3D {

	init(el, i) {
		this.el = el

		this.x = 0
		this.y = 0

		this.my = 1 - ((i % 5) * STAGGER)                    // vertical depth (per column)

		this.hx = 0
		this.hy = 0
		this.hover = 0

		this.shift = Math.floor(i / 5) % 2   // every other row sits half a card over

		this.geometry = geometry
		this.material = material.clone()
		this.material.transparent = true

		this.material.uniforms = {
			u_texture: { value: 0 },
			u_res: { value: new THREE.Vector2(1, 1) },
			u_size: { value: new THREE.Vector2(1, 1) },
			u_diff: { value: 0 },
			u_dim: { value: 1 },
			u_tilt: { value: new THREE.Vector2(0, 0) },
			u_card: { value: new THREE.Vector2(1, 1) },
			u_depth: { value: TILT_DEPTH },
			u_hover: { value: 0 },
			u_point: { value: new THREE.Vector2(0.5, 0.5) },
			u_glare: { value: GLARE },
			u_smoke: { value: SMOKE },
			u_seed: { value: (i % 25) * 7.3 },
			u_radius: { value: TILE_RADIUS }
		}

		this.texture = loader.load(this.el.dataset.src, (texture) => {
			texture.minFilter = THREE.LinearFilter
			texture.generateMipmaps = false

			const { naturalWidth, naturalHeight } = texture.image
			const { u_size, u_texture } = this.material.uniforms

			u_texture.value = texture
			u_size.value.x = naturalWidth
			u_size.value.y = naturalHeight
		})

		this.mesh = new THREE.Mesh(this.geometry, this.material)
		this.mesh.userData.plane = this
		this.add(this.mesh)

		this.resize()
	}

	update = (x, y, max, diff) => {
		const { right, bottom } = this.rect
		const { u_diff } = this.material.uniforms

		const cw = this.rect.width + 1    // one slot in the grid
		const ch = this.rect.height + 1

		// where the card would sit on a flat staggered wall, measured from the center, in cards
		const u = gsap.utils.wrap(-max.x / 2, max.x / 2, x + this.shift * cw / 2 - this.xOffset) / cw
		const v = gsap.utils.wrap(-max.y / 2, max.y / 2, y - this.yOffset) / ch
		const r = Math.hypot(u, v)

		// size by distance, and pull outer cards inward by the matching amount
		const near = 1 / Math.cosh(r / FOCUS) ** 2
		const size = MIN_SIZE + (1 - MIN_SIZE) * near
		const reach = MIN_SIZE * r + (1 - MIN_SIZE) * FOCUS * Math.tanh(r / FOCUS)
		const pull = r ? reach / r : 1

		this.x = u * pull * cw
		this.y = v * pull * ch

		u_diff.value = diff
		this.material.uniforms.u_dim.value = MIN_LIGHT + (1 - MIN_LIGHT) * near
		this.mesh.scale.set(this.rect.width * size * PAD, this.rect.height * size * PAD, 1)

		this.position.x = this.x
		this.position.y = this.y

		// hover: the card tips away where the mouse is, like pressing on a credit card
		let hx = 0
		let hy = 0
		let over = 0
		const m = pointer.local
		if (m) {
			const dx = (m.x - this.x) / (this.mesh.scale.x / 2)
			const dy = (m.y - this.y) / (this.mesh.scale.y / 2)
			if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) {
				hx = dx
				hy = dy
				over = 1
			}
		}
		this.hx += (hx - this.hx) * 0.12
		this.hy += (hy - this.hy) * 0.12
		this.hover += (over - this.hover) * 0.12
		this.mesh.scale.multiplyScalar(1 + LIFT * this.hover)
		this.material.uniforms.u_hover.value = this.hover
		// everything rests slightly dim; only the card under the mouse lights up
		const rest = this.material.uniforms.u_dim.value * (canHover ? IDLE_DIM : 1)
		this.material.uniforms.u_dim.value = rest + (1 - rest) * this.hover
		this.material.uniforms.u_point.value.set(0.5 - this.hx * LIGHT_SHIFT, 0.5 - this.hy * LIGHT_SHIFT)
		const max_tilt = TILT_ANGLE * Math.PI / 180
		this.material.uniforms.u_tilt.value.set(this.hx * max_tilt, -this.hy * max_tilt)
		this.material.uniforms.u_card.value.set(this.mesh.scale.x, this.mesh.scale.y)
	}

	resize() {
		this.rect = this.el.getBoundingClientRect()

		// measure from the frame's corner, not the screen's
		const box = frame.getBoundingClientRect()
		const r = this.rect
		this.rect = { left: r.left - box.left, top: r.top - box.top, width: r.width, height: r.height,
			right: r.right - box.left, bottom: r.bottom - box.top }

		const { left, top, width, height } = this.rect
		const { u_res } = this.material.uniforms

		this.xOffset = (left + (width / 2)) - (ww / 2)
		this.yOffset = (top + (height / 2)) - (wh / 2)

		this.position.x = this.xOffset
		this.position.y = this.yOffset

		u_res.value.x = width
		u_res.value.y = height

		this.mesh.scale.set(width, height, 1)
	}
}

const core = new Core()
