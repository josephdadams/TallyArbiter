import React from 'react'
import clsx from 'clsx'
import Layout from '@theme/Layout'
import Link from '@docusaurus/Link'
import useBaseUrl from '@docusaurus/useBaseUrl'
import styles from './index.module.css'
import HomepageFeatures from '../components/HomepageFeatures'

const PIPELINE = [
	{
		step: 'Sources',
		body: 'Your switchers, mixers and playout systems — ATEM, Carbonite, OBS, vMix, TSL, OSC and more, all at once.',
		href: '/docs/usage/sections/sources',
	},
	{
		step: 'Arbitration',
		body: 'One camera, several switchers, one answer: Tally Arbiter decides what is really on preview and program.',
		href: '/docs/usage/sections/devices',
	},
	{
		step: 'Outputs',
		body: 'Phones, M5Sticks, blink(1), relays, GPO, UMDs, webhooks, MQTT — whatever your crew is actually looking at.',
		href: '/docs/usage/sections/listener-clients',
	},
]

function HomepageHeader() {
	return (
		<header className={styles.hero}>
			<div className={styles.heroGlow} aria-hidden="true" />
			<div className={clsx('container', styles.heroInner)}>
				<div className={styles.heroCopy}>
					<p className={styles.eyebrow}>
						<span className={styles.dot} aria-hidden="true" />
						Open-source tally for live production
					</p>
					<h1 className={styles.heroTitle}>Every camera knows when it&rsquo;s live.</h1>
					<p className={styles.heroSubtitle}>
						Tally Arbiter combines tally data from all of your video switchers and decides, per camera, what is on
						preview and what is on program &mdash; then sends it to every tally light you own.
					</p>
					<div className={styles.heroButtons}>
						<Link className="button button--primary button--lg" to="/docs/intro">
							Get started
						</Link>
						<Link
							className={clsx('button button--outline button--lg', styles.heroGhost)}
							to="/docs/installation/desktop-app"
						>
							Install it
						</Link>
					</div>
					<p className={styles.heroMeta}>
						Free and open source &middot; Windows, macOS, Linux, Docker and Raspberry Pi
					</p>
				</div>

				<div className={styles.heroShot}>
					<figure className={styles.browserFrame}>
						<div className={styles.browserBar} aria-hidden="true">
							<span className={styles.browserDot} />
							<span className={styles.browserDot} />
							<span className={styles.browserDot} />
						</div>
						<img
							src={useBaseUrl('/img/ui/producer.png')}
							alt="The Tally Arbiter Producer page, showing each camera's current tally state, the connected tally clients, and a chat panel"
							width={1440}
							height={889}
							loading="eager"
						/>
					</figure>
					<figure className={styles.tallyCard}>
						<img
							src={useBaseUrl('/img/ui/tally-program.png')}
							alt="A phone-sized web tally page showing Camera 1 on program, filling the screen in red"
							width={900}
							height={600}
							loading="lazy"
						/>
					</figure>
				</div>
			</div>
		</header>
	)
}

function Pipeline() {
	return (
		<section className={styles.pipeline}>
			<div className="container">
				<h2 className={styles.sectionTitle}>How it fits together</h2>
				<p className={styles.sectionLede}>Three ideas carry the whole configuration.</p>
				<ol className={styles.pipelineList}>
					{PIPELINE.map(({ step, body, href }, i) => (
						<li key={step} className={styles.pipelineItem}>
							<Link to={href} className={styles.pipelineLink}>
								<span className={styles.pipelineIndex}>{String(i + 1).padStart(2, '0')}</span>
								<span className={styles.pipelineStep}>{step}</span>
								<span className={styles.pipelineBody}>{body}</span>
							</Link>
						</li>
					))}
				</ol>
			</div>
		</section>
	)
}

function CallToAction() {
	return (
		<section className={styles.cta}>
			<div className={clsx('container', styles.ctaInner)}>
				<div>
					<h2 className={styles.ctaTitle}>Put a tally light on a phone in five minutes.</h2>
					<p className={styles.ctaBody}>
						Install it, add your switcher as a Source, add a camera as a Device, and scan the QR code on the home page.
					</p>
				</div>
				<div className={styles.ctaButtons}>
					<Link className="button button--primary button--lg" to="/docs/intro">
						Read the docs
					</Link>
					<Link
						className={clsx('button button--outline button--lg', styles.heroGhost)}
						to="https://github.com/josephdadams/TallyArbiter"
					>
						View on GitHub
					</Link>
				</div>
			</div>
		</section>
	)
}

export default function Home() {
	return (
		<Layout
			title="Tally arbitration for live production"
			description="Tally Arbiter combines tally data from multiple video switchers and sends an accurate preview and program state to every tally light you own."
		>
			<HomepageHeader />
			<main>
				<Pipeline />
				<HomepageFeatures />
				<CallToAction />
			</main>
		</Layout>
	)
}
