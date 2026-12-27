# @lunariajs/action

This Action for [Lunaria](https://lunaria.dev/) comments on pull requests with what merging them does to each file that Lunaria tracks, and marks the files to check before merging.

To set it up, read the guide in the [Lunaria GitHub Action docs](https://lunaria.dev/integrations/github-action).

The Action runs the `@lunariajs/core` that your project installed, v1 or later, so that its overview follows the same rules as your dashboard. Install your project's dependencies in a step before it, and set `working-directory` when the package that depends on Lunaria isn't at the root of your repository. With Yarn, set `nodeLinker: node-modules`: the Action can't load packages installed with Plug'n'Play.

The Action fetches the pull request with Git, so a private repository can't set `persist-credentials: false` in `actions/checkout`. Self-hosted runners need Git 2.38 or later. Behind a proxy, they also need a version of the runner with Node.js 24.14 or later.

## Sponsors

Lunaria is a free and open-source software (FOSS) maintained thanks to community and company sponsorships.

[Sponsor Lunaria](https://github.com/sponsors/yanthomasdev)

<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/yanthomasdev/static/sponsorkit/sponsors.svg">
    <img src='https://cdn.jsdelivr.net/gh/yanthomasdev/static/sponsorkit/sponsors.svg'/>
  </a>
</p>
