// Which parts of the rebuild may import which. `npm run boundaries`
const app = (name) => `^apps/${name}/`;

module.exports = {
  forbidden: [
    {
      name: 'frontend-and-backend-are-separate',
      comment: 'They only share packages/contract.',
      severity: 'error',
      from: { path: app('(web|desktop)') },
      to: { path: app('server') },
    },
    {
      name: 'backend-does-not-use-the-frontend',
      severity: 'error',
      from: { path: app('server') },
      to: { path: app('(web|desktop)') },
    },
    {
      name: 'web-runs-without-the-desktop',
      comment: 'The web app must work in a plain browser.',
      severity: 'error',
      from: { path: app('web') },
      to: { path: `${app('desktop')}|node_modules/electron/` },
    },
    {
      name: 'the-contract-depends-on-nothing-here',
      severity: 'error',
      from: { path: '^packages/contract/' },
      to: { path: '^apps/' },
    },
    {
      name: 'the-design-system-depends-on-nothing-here',
      comment: 'It may read the contract’s types, and nothing in apps/.',
      severity: 'error',
      from: { path: '^packages/design-system/' },
      to: { path: '^apps/' },
    },
    {
      name: 'new-code-does-not-use-the-old-app',
      comment: 'Copy what you need; the old app gets deleted.',
      severity: 'error',
      from: { path: '^(apps|packages)/' },
      to: { path: '^(server\\.js|public|electron|hooks|lib|test)(/|$)' },
    },
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    { name: 'imports-resolve', severity: 'error', from: {}, to: { couldNotResolve: true } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '/generated/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
  },
};
