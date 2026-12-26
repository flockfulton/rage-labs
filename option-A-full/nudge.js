// NUDGE: the first time the wall is on screen, it drifts sideways and comes back.
// To remove it: delete this file and the nudge.js line in index.html.
;(() => {
	const DISTANCE = 140 // how far it drifts

	const box = document.querySelector('.js-frame')
	const watcher = new IntersectionObserver(([entry]) => {
		if (!entry.isIntersecting) return
		watcher.disconnect()

		const move = { x: 0 }
		let last = 0
		const tween = gsap.to(move, {
			x: -DISTANCE,
			duration: 0.9,
			delay: 0.3,
			ease: 'power2.inOut',
			yoyo: true,
			repeat: 1,
			onUpdate() {
				core.tx += move.x - last
				last = move.x
			}
		})

		// the viewer takes over: stop nudging
		const stop = () => tween.kill()
		box.addEventListener('pointerdown', stop, { once: true })
		box.addEventListener('wheel', stop, { once: true, passive: true })
	}, { threshold: 0.6 })

	watcher.observe(box)
})()
