const frame = document.querySelector('.js-frame')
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

const SPREAD = 0.18   // extra gap in the middle (0 = off)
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
window.addEventListener('keydown', (e) => {
	if (e.key === 'Escape') closeLightbox()
})

/** FILL **/
// on tall screens (phones) add more rows of the same tiles, so the wall covers the whole screen
function fillGrid() {
	const grid = document.querySelector('.js-grid')
	const tiles = [...grid.children]

	for (let n = 0; n < 20 && grid.offsetHeight < wh * 1.5; n++) {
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
		window.addEventListener('wheel', this.onWheel)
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
			inertia: true,
			minimumMovement: 8,
			onPress() {
				// a press that stops a throw should not open a picture
				const throwing = !!(this.tween && this.tween.isActive())
				start = { x: this.x, y: this.y, tx: core.tx, ty: core.ty, throwing }
			},
			onDrag: follow,
			onThrowUpdate: follow,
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

		this.planes.length
			&& this.planes.forEach(plane =>
				plane.update(this.cx, this.cy, this.max, this.diff, { x: 0, y: 0 }))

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

		this.tx += this.wheel.x
		this.ty -= this.wheel.y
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

varying vec2 vUv;

void main(){
  vec3 pos = position;

  pos.y *= 1. - u_diff;
  pos.x *= 1. - u_diff;

  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.);
}
`

const fragmentShader = `
precision mediump float;

uniform vec2 u_res;
uniform vec2 u_size;
uniform float u_radius;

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

void main() {
    vec2 uvCover = cover(u_res, u_size, vUv);
    vec4 texel = texture2D(u_texture, uvCover);

    // rounded corners: distance from this pixel to a rounded rectangle
    vec2 p = (vUv - 0.5) * u_res;
    vec2 q = abs(p) - (u_res * 0.5 - u_radius);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_radius;
    float edge = 1.0 - smoothstep(-0.5, 0.5, d);

    gl_FragColor = vec4(texel.rgb, texel.a * edge);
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

		this.geometry = geometry
		this.material = material.clone()
		this.material.transparent = true

		this.material.uniforms = {
			u_texture: { value: 0 },
			u_res: { value: new THREE.Vector2(1, 1) },
			u_size: { value: new THREE.Vector2(1, 1) },
			u_diff: { value: 0 },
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

	update = (x, y, max, diff, lens) => {
		const { right, bottom } = this.rect
		const { u_diff } = this.material.uniforms

		this.y = gsap.utils.wrap(
			-(max.y - bottom),
			bottom,
			y * this.my
		) - this.yOffset

		this.x = gsap.utils.wrap(
			-(max.x - right),
			right,
			x
		) - this.xOffset

		u_diff.value = diff

		// fisheye on the spacing only: wider gaps in the middle, normal gaps farther out.
		// cards never change size
		const rx = this.rect.width * 1.2
		const ry = this.rect.height * 1.2
		this.x += SPREAD * rx * Math.tanh(this.x / rx)
		this.y += SPREAD * ry * Math.tanh(this.y / ry)

		this.position.x = this.x
		this.position.y = this.y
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

new Core()
