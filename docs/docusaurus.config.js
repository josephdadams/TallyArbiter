/** @type {import('@docusaurus/types').DocusaurusConfig} */
module.exports = {
	title: 'TallyArbiter Documentation',
	tagline: 'Tally arbitration for live production',
	url: 'https://docs.tallyarbiter.com',
	baseUrl: '/',
	onBrokenLinks: 'throw',
	markdown: {
		hooks: {
			onBrokenMarkdownLinks: 'warn',
		},
	},
	favicon: 'img/favicon.png',
	organizationName: 'josephdadams', // Usually your GitHub org/user name.
	projectName: 'TallyArbiter', // Usually your repo name.
	themeConfig: {
		image: 'img/social-card.png',
		metadata: [
			{
				name: 'description',
				content:
					'Documentation for Tally Arbiter, open-source software that combines tally data from multiple video switchers and drives every kind of tally light.',
			},
		],
		colorMode: {
			respectPrefersColorScheme: true,
		},
		navbar: {
			title: '',
			logo: {
				alt: 'TallyArbiter Logo',
				src: 'img/logo.png',
			},
			items: [
				{
					type: 'doc',
					docId: 'intro',
					position: 'left',
					label: 'Documentation',
				},
				{
					type: 'doc',
					docId: 'installation/desktop-app',
					position: 'left',
					label: 'Install',
				},
				{
					type: 'doc',
					docId: 'usage/troubleshooting',
					position: 'left',
					label: 'Troubleshooting',
				},
				{
					href: 'https://github.com/josephdadams/TallyArbiter',
					position: 'right',
					className: 'navbar-github-link',
					'aria-label': 'TallyArbiter on GitHub',
				},
			],
		},
		footer: {
			style: 'dark',
			links: [
				{
					title: 'Documentation',
					items: [
						{ label: 'Introduction', to: '/docs/intro' },
						{ label: 'Installation', to: '/docs/installation/desktop-app' },
						{ label: 'Sources', to: '/docs/usage/sections/sources' },
						{ label: 'Listener clients', to: '/docs/usage/sections/listener-clients' },
						{ label: 'Troubleshooting', to: '/docs/usage/troubleshooting' },
					],
				},
				{
					title: 'Project',
					items: [
						{ label: 'GitHub', href: 'https://github.com/josephdadams/TallyArbiter' },
						{ label: 'Releases', href: 'https://github.com/josephdadams/TallyArbiter/releases' },
						{ label: 'Issues', href: 'https://github.com/josephdadams/TallyArbiter/issues' },
						{ label: 'Docker Hub', href: 'https://hub.docker.com/r/josephdadams/tallyarbiter' },
						{ label: 'npm', href: 'https://www.npmjs.com/package/tallyarbiter' },
					],
				},
				{
					title: 'For developers',
					items: [
						{ label: 'Build your own listener', to: '/docs/developers/own-listener-client' },
						{ label: 'HTTP endpoints', to: '/docs/developers/rest-api' },
						{ label: 'Contributing', to: '/docs/developers/tally-arbiter' },
					],
				},
			],
			copyright: `Copyright © ${new Date().getFullYear()} Joseph Adams & Contributors. Documentation built with ❤ and Docusaurus.`,
		},
	},
	presets: [
		[
			'@docusaurus/preset-classic',
			{
				docs: {
					sidebarPath: require.resolve('./sidebars.js'),
					// Please change this to your repo.
					editUrl: 'https://github.com/josephdadams/TallyArbiter/edit/HEAD/docs/',
				},
				theme: {
					customCss: require.resolve('./src/css/custom.css'),
				},
			},
		],
	],
}
