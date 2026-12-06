# Your personal Wrapped page

This is a static publishing template, not a copy of the Wrapped application. Your page shows your exported report, selected stats, cards, and optional video. It does not collect stats or offer sign-in. **Make your own Wrapped** takes visitors to the main application.

## First publication

1. Choose **Use this template / Create a new repository** on the published template. Create a public repository in your own account, then clone **your new repository**. Cloning the template alone does not give you a personal repository.
2. On [GitHub Wrapped](https://jamesmontemagno.github.io/wrapped/), open Share / **Publish on GitHub Pages**. Choose data, preview the report, confirm the public-data warning, and build/download `wrapped-site.zip`.
3. Copy that single ZIP to the root of your repository. Do not unpack it there. Commit it and push to `main`.
4. Under repository **Settings / Pages**, choose **GitHub Actions** as the source. If the first run failed before this setting was enabled, rerun it.
5. Inspect **Actions / Publish personal Wrapped**. Open the Pages URL from its successful deployment.

For another year or a refreshed snapshot, replace `wrapped-site.zip`, commit, and push again. The page is a frozen report, never an automatic recollection of your account.

GitHub browser uploads allow at most 25 MiB per file. Larger ZIPs require local Git. The exporter limits ZIPs to 90 MiB; Git warns above 50 MiB and blocks files above 100 MiB. If too large, omit video or generate a smaller version. Binary history grows with each replacement.

## Privacy

Everything in the ZIP and the public repository is readable, including embedded/downloadable JSON, local AI aggregates you selected, private counts you opted into, and video frames. Credentials and raw prompts/history are not intended publishing inputs. Review your data before committing.

`noindex` discourages indexing; it is not authentication. Disabling Pages does not remove the repository ZIP, Git history, downloaded copies, or cached previews. Do not publish information you need to keep confidential.

Pages is not unlimited video hosting: published sites are limited to 1 GB and have a soft 100 GB monthly bandwidth limit. See [Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

## Local validation

No npm dependencies or build step:

```sh
python -m unittest discover -s tools -p "test_*.py"
python tools/unpack.py wrapped-site.zip _site
python -m http.server 8000 --directory _site
```

Choose a new output directory for each unpack. The validator rejects unsafe paths, duplicates, symlinks, unexpected files, invalid manifests, and excessive sizes. It only extracts static files and never runs code from your ZIP. The workflow deploys the extracted artifact without committing generated files.

## Maintainer setup

The source for this template lives in `templates/personal-wrapped-pages` in the Wrapped application repository. Publish **the contents of this directory** into a separate repository and mark it as a template under Settings. This directory does not become a separately hosted template automatically.

Set `VITE_PUBLISH_TEMPLATE_URL` on the main Wrapped build to that repository's real HTTPS GitHub URL to enable its template link. No GitHub write token or changes to the stats sign-in are needed.
