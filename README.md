# Petr Karasek Photography

A personal photo gallery, starting with a dependency-free static landing page
hosted on Cloudflare Pages.

## Local development

Open `index.html` in a browser, or serve the repository root with any static
file server. Run the automated page check with:

```sh
node --test
```

## Cloudflare Pages deployment

The GitHub repository is connected to Cloudflare Pages. Configure the Pages
project with:

- Production branch: `main`
- Framework preset: `None`
- Build command: `exit 0`
- Build output directory: `/`

After that one-time configuration, every push to `main` creates a production
deployment. Pull requests and other branches receive preview deployments when
branch previews are enabled in Cloudflare.
