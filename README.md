# animus-subject-opentargets-targets

Open Targets Platform targets subject backend plugin for Animus.

This plugin uses the public Open Targets Platform GraphQL API to expose therapeutic target search results and target annotations as Animus subjects.

## Usage

```sh
animus plugin install launchapp-dev/animus-subject-opentargets-targets
```

Optional environment:

- `OPEN_TARGETS_QUERY`: target search query, default `BRCA1`
- `OPEN_TARGETS_API_URL`: GraphQL API URL, default `https://api.platform.opentargets.org/api/v4/graphql`
- `OPEN_TARGETS_LOCAL_QUERY`: local post-fetch text filter
- `OPEN_TARGETS_LIMIT`: max targets from 1 to 50, default `10`

Subject IDs use Open Targets/Ensembl target IDs:

```sh
animus subject get --kind opentargets.target --id opentargets.target:ENSG00000012048
```

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run manifest
```
