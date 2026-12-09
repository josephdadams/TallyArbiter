import React from 'react'
import styles from './HomepageFeatures.module.css'

const FeatureList = [
	{
		title: 'Every kind of tally light',
		Svg: require('../../static/img/features/devices.svg').default,
		description: 'From a phone in an operator’s hand to an M5Stick, a blink(1), a relay or a GPO on a camera CCU.',
	},
	{
		title: 'Several switchers, one answer',
		Svg: require('../../static/img/features/switchers.svg').default,
		description:
			'A camera on input 1 here and scene 2 there is still one camera. Tally Arbiter arbitrates across all of it.',
	},
	{
		title: 'Tally beyond the building',
		Svg: require('../../static/img/features/cloud.svg').default,
		description:
			'Relay source, device and tally data from a closed production network to a server your crew can reach.',
	},
	{
		title: 'A page for the producer',
		Svg: require('../../static/img/features/producer.svg').default,
		description:
			'Every device’s state at a glance, every connected client listed, and a flash to get someone’s attention.',
	},
	{
		title: 'Talk to the floor',
		Svg: require('../../static/img/features/chat.svg').default,
		description: 'Send a message straight to the tally screen an operator is already looking at.',
	},
	{
		title: 'As many cameras as you have',
		Svg: require('../../static/img/features/camera.svg').default,
		description:
			'No device limit, no licence tiers — a two-camera stream and a twenty-camera show run the same software.',
	},
]

function Feature({ Svg, title, description }) {
	return (
		<li className={styles.card}>
			<div className={styles.art} aria-hidden="true">
				<Svg className={styles.svg} role="presentation" />
			</div>
			<h3 className={styles.cardTitle}>{title}</h3>
			<p className={styles.cardBody}>{description}</p>
		</li>
	)
}

export default function HomepageFeatures() {
	return (
		<section className={styles.features}>
			<div className="container">
				<h2 className={styles.title}>Built for the way shows actually run</h2>
				<ul className={styles.grid}>
					{FeatureList.map((props) => (
						<Feature key={props.title} {...props} />
					))}
				</ul>
			</div>
		</section>
	)
}
