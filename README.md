# fx-ui

fx-ui is a mod for [fx](https://github.com/vercel-labs/fx).

It uses [@ui-sdk/web](https://ui-sdk.dev) components to create HTML artifacts that you can also operate with an agent, using the UI SDK agent tools. Your changes in the browser are picked up by the agent too, so you can work on the same artifact together: click around yourself, or ask fx to do it for you.

## Install

Mods are in fx's dev channel, so switch to it first. You also need Node 20 or newer.

```sh
fx upgrade --channel dev
fx mod add https://github.com/shadcn/fx-ui
```

## Try it

Start fx in any folder and ask:

```
Show me a customers table for a SaaS admin with 30 sample customers: name, plan, status, country and monthly revenue. Add filters for plan and status, and a search field.
```

An artifact opens with the table. Then keep talking to the agent while it is open:

```
Show me only the churned customers on the Pro plan.
```

The agent sets the filters on the artifact you already have, and you watch them change.

## Deploy an Artifact

Every artifact is a plain folder at `.ui/<name>/` in the folder you started fx in: an `index.html` and the files it loads, with no build step. Add Vercel's skills once:

```sh
npx skills add vercel-labs/agent-skills
```

Then, with an artifact open, ask:

```
Deploy that artifact to Vercel.
```

The agent deploys the artifact's folder as its own Vercel project and gives you the preview link. Ask again after a change to update it.

A deployed artifact has no agent behind it. Its controls and filters keep working, and a form tells the visitor that nothing was sent.

## License

Apache-2.0. `assets/` holds a build of `@ui-sdk/web`, which is Apache-2.0 too.
