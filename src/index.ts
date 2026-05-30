import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-opentargets-targets";
const VERSION = "0.1.0";
const SUBJECT_KIND = "opentargets.target";
const DEFAULT_API_URL = "https://api.platform.opentargets.org/api/v4/graphql";
const DEFAULT_QUERY = "BRCA1";

const SEARCH_QUERY = `
query SearchTargets($queryString: String!, $size: Int!) {
  search(queryString: $queryString, entityNames: ["target"], page: { index: 0, size: $size }) {
    total
    hits {
      id
      name
      entity
      description
    }
  }
}`;

const TARGET_QUERY = `
query Target($ensemblId: String!) {
  target(ensemblId: $ensemblId) {
    id
    approvedSymbol
    approvedName
    biotype
    functionDescriptions
    genomicLocation {
      chromosome
      start
      end
      strand
    }
    tractability {
      modality
      label
      value
    }
  }
}`;

interface Config {
  apiUrl: string;
  query: string;
  localQuery?: string;
  limit: number;
}

interface GraphQLError {
  message?: string;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLError[];
}

interface OpenTargetsSearchHit {
  id?: string;
  name?: string;
  entity?: string;
  description?: string;
}

interface SearchData {
  search?: {
    total?: number;
    hits?: OpenTargetsSearchHit[];
  };
}

interface GenomicLocation {
  chromosome?: string;
  start?: number;
  end?: number;
  strand?: number;
}

interface TractabilityAssessment {
  modality?: string;
  label?: string;
  value?: boolean;
}

interface OpenTargetsTarget {
  id?: string;
  approvedSymbol?: string;
  approvedName?: string;
  biotype?: string;
  functionDescriptions?: string[];
  genomicLocation?: GenomicLocation | null;
  tractability?: TractabilityAssessment[];
}

interface TargetData {
  target?: OpenTargetsTarget | null;
}

type TargetRecord = OpenTargetsSearchHit & OpenTargetsTarget;

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).trim();
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readConfig(): Config {
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("OPEN_TARGETS_API_URL"), DEFAULT_API_URL),
    query: optionalEnv("OPEN_TARGETS_QUERY") ?? DEFAULT_QUERY,
    localQuery: optionalEnv("OPEN_TARGETS_LOCAL_QUERY"),
    limit: readPositiveInt(optionalEnv("OPEN_TARGETS_LIMIT"), 10, 50),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function normalizeLabelValue(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "unknown";
}

function targetId(record: TargetRecord): string {
  return record.id ?? "";
}

function targetSubjectId(id: string): string {
  return `${SUBJECT_KIND}:${encodePart(id)}`;
}

function parseTargetSubjectId(id: string): string {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const value = decodePart(raw).trim();
  if (!/^[A-Za-z0-9_.:-]+$/.test(value)) throw new Error(`expected id '${SUBJECT_KIND}:<target-id>', got '${id}'`);
  return value;
}

function titleFromTarget(record: TargetRecord): string {
  return record.approvedSymbol ?? record.name ?? targetId(record);
}

function locationFromTarget(record: TargetRecord): string | undefined {
  const location = record.genomicLocation;
  if (!location?.chromosome || location.start === undefined || location.end === undefined) return undefined;
  const strand = location.strand === -1 ? "-" : location.strand === 1 ? "+" : undefined;
  return [location.chromosome, `${location.start}-${location.end}`, strand].filter(Boolean).join(":");
}

function descriptionFromTarget(record: TargetRecord): string | undefined {
  const summary = record.approvedName ?? record.description ?? record.functionDescriptions?.[0];
  const location = locationFromTarget(record);
  return [summary, record.biotype, location].filter(Boolean).join(" | ") || undefined;
}

function nativeStatus(record: TargetRecord): string {
  return record.biotype ? normalizeLabelValue(record.biotype) : "target-search-hit";
}

function statusFromTarget(record: TargetRecord): SubjectStatus {
  return record.approvedSymbol || record.approvedName ? "done" : "ready";
}

function tractabilityLabels(record: TargetRecord): string[] {
  return (record.tractability ?? [])
    .filter((entry) => entry.value && entry.label)
    .map((entry) => [entry.modality, entry.label].filter(Boolean).join(":"));
}

function priorityFromTarget(record: TargetRecord): number {
  if (normalizeLabelValue(record.biotype ?? "") === "protein-coding") return 2;
  if (record.approvedSymbol || record.name) return 3;
  return 4;
}

function labelsFromTarget(record: TargetRecord): string[] {
  const labels = new Set<string>(["opentargets", "target", nativeStatus(record)]);
  const id = targetId(record);
  if (id) labels.add(`target-id:${normalizeLabelValue(id)}`);
  if (record.entity) labels.add(`entity:${normalizeLabelValue(record.entity)}`);
  if (record.biotype) labels.add(`biotype:${normalizeLabelValue(record.biotype)}`);
  if (record.genomicLocation?.chromosome) labels.add(`chromosome:${normalizeLabelValue(record.genomicLocation.chromosome)}`);
  for (const tractability of tractabilityLabels(record).slice(0, 8)) labels.add(`tractability:${normalizeLabelValue(tractability)}`);
  return [...labels];
}

function openTargetsUrl(record: TargetRecord): string | undefined {
  const id = targetId(record);
  return id ? `https://platform.opentargets.org/target/${encodePart(id)}` : undefined;
}

function subjectFromTarget(_config: Config, record: TargetRecord, fetchedAt = new Date().toISOString()): Subject {
  return {
    id: targetSubjectId(targetId(record)),
    kind: SUBJECT_KIND,
    title: titleFromTarget(record),
    description: descriptionFromTarget(record),
    status: statusFromTarget(record),
    created_at: fetchedAt,
    updated_at: fetchedAt,
    labels: labelsFromTarget(record),
    assignee: record.entity ?? record.biotype,
    url: openTargetsUrl(record),
    native_status: nativeStatus(record),
    priority: priorityFromTarget(record),
    custom: {
      target_id: record.id,
      approved_symbol: record.approvedSymbol,
      approved_name: record.approvedName,
      search_name: record.name,
      entity: record.entity,
      biotype: record.biotype,
      genomic_location: record.genomicLocation,
      location: locationFromTarget(record),
      function_descriptions: record.functionDescriptions,
      tractability_true: tractabilityLabels(record),
      tractability_count: record.tractability?.length,
      raw: record,
    },
  };
}

function graphQLErrorMessage(errors: GraphQLError[] | undefined): string | undefined {
  if (!errors || errors.length === 0) return undefined;
  return errors.map((error) => error.message ?? "unknown GraphQL error").join("; ");
}

function searchHitsFromResponse(response: GraphQLResponse<SearchData>): OpenTargetsSearchHit[] {
  const errorMessage = graphQLErrorMessage(response.errors);
  if (errorMessage) throw new Error(errorMessage);
  return response.data?.search?.hits ?? [];
}

function targetFromResponse(response: GraphQLResponse<TargetData>, id: string): OpenTargetsTarget {
  const errorMessage = graphQLErrorMessage(response.errors);
  if (errorMessage) throw new Error(errorMessage);
  const target = response.data?.target;
  if (!target?.id) throw new Error(`Open Targets target not found: ${id}`);
  return target;
}

function matchesConfiguredFilters(config: Config, record: TargetRecord): boolean {
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [
    targetId(record),
    titleFromTarget(record),
    descriptionFromTarget(record),
    record.approvedName,
    record.approvedSymbol,
    record.biotype,
    record.entity,
    locationFromTarget(record),
    tractabilityLabels(record).join(" "),
  ].join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, record: TargetRecord, params: SubjectListParams): boolean {
  if (!targetId(record) || !matchesConfiguredFilters(config, record)) return false;
  const subject = subjectFromTarget(config, record);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class OpenTargetsClient {
  constructor(private readonly config: Config) {}

  async graphQL<T>(query: string, variables: Record<string, unknown>): Promise<GraphQLResponse<T>> {
    const response = await fetch(this.config.apiUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
      body: JSON.stringify({ query, variables }),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Open Targets API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as GraphQLResponse<T>;
  }

  async search(): Promise<OpenTargetsSearchHit[]> {
    return searchHitsFromResponse(await this.graphQL<SearchData>(SEARCH_QUERY, { queryString: this.config.query, size: this.config.limit }));
  }

  async get(id: string): Promise<OpenTargetsTarget> {
    return targetFromResponse(await this.graphQL<TargetData>(TARGET_QUERY, { ensemblId: id }), id);
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: OpenTargetsClient; config: Config } | null = null;
  const runtime = (): { client: OpenTargetsClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new OpenTargetsClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const records = await client.search();
      return {
        subjects: records.filter((record) => matchesFilters(config, record, params)).map((record) => subjectFromTarget(config, record)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromTarget(config, await client.get(parseTargetSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["target-search-hit", "protein-coding", "lncrna", "processed-pseudogene", "gene"],
        status_dispatch_hints: [{ native_status: "protein-coding", status: "done" }],
        custom_fields: [
          "target_id",
          "approved_symbol",
          "approved_name",
          "search_name",
          "entity",
          "biotype",
          "genomic_location",
          "location",
          "function_descriptions",
          "tractability_true",
          "tractability_count",
          "raw",
        ],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.search();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  OpenTargetsClient,
  descriptionFromTarget,
  graphQLErrorMessage,
  labelsFromTarget,
  locationFromTarget,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  openTargetsUrl,
  parseTargetSubjectId,
  priorityFromTarget,
  searchHitsFromResponse,
  statusFromTarget,
  subjectFromTarget,
  targetFromResponse,
  targetId,
  targetSubjectId,
  titleFromTarget,
  tractabilityLabels,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "Open Targets Platform targets subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "OPEN_TARGETS_QUERY", description: `Optional Open Targets search query. Defaults to ${DEFAULT_QUERY}.`, required: false },
    { name: "OPEN_TARGETS_API_URL", description: `Optional Open Targets GraphQL API URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "OPEN_TARGETS_LOCAL_QUERY", description: "Optional local text query applied to target records after fetch.", required: false },
    { name: "OPEN_TARGETS_LIMIT", description: "Optional maximum target count from 1 to 50. Defaults to 10.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
