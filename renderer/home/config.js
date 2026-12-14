// Mirrors the root config.js (the web frontend on main). Keep the two in step.
// Logo paths are absolute app paths here (served from app://launcher/public/logos/).
export const config = {
  org: 'WorkableProjects',

  // Flip to true once the Launcher itself is live, so it gets a tile too.
  launcherLaunched: false,
  launcherRepo: 'Launcher',

  // Repos that never get a link (matched case-insensitively, spaces/dashes/underscores ignored).
  noLink: [],

  // Logos for launched apps, keyed by exact repo name. Anything missing falls back to initials.
  logos: {
    BHSbloodDRIVE: '/public/logos/bhs-blood-drive.svg',
    BohrifiedLauncher: '/public/logos/Bohrified SS.png',
    ChemistryWorks: '/public/logos/chemworks-mark.png',
    Zuno: '/public/logos/zuno-app-icon.svg',
  },

  // Optional per-repo link overrides: { 'RepoName': 'https://...' }
  links: {},

  // Hide forks and archived repos.
  hideForks: true,
  hideArchived: true,

  // Hide GitHub's special dot-repos (.github is the org profile, not an app). App only; the web
  // frontend on main still lists it.
  hideDotRepos: true,
};

export const { org, launcherLaunched, launcherRepo, noLink, logos, links, hideForks, hideArchived } = config;
export default config;
