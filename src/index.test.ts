import { describe, expect, it } from "vitest";
import {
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
} from "./index";

const config = {
  apiUrl: "https://api.platform.opentargets.org/api/v4/graphql",
  query: "BRCA1",
  limit: 10,
};

const searchHit = {
  id: "ENSG00000012048",
  name: "BRCA1",
  entity: "target",
  description: "BRCA1 DNA repair associated",
};

const target = {
  id: "ENSG00000012048",
  approvedSymbol: "BRCA1",
  approvedName: "BRCA1 DNA repair associated",
  biotype: "protein_coding",
  functionDescriptions: ["E3 ubiquitin-protein ligase involved in DNA repair."],
  genomicLocation: {
    chromosome: "17",
    start: 43044292,
    end: 43170245,
    strand: -1,
  },
  tractability: [
    { modality: "SM", label: "Druggable Family", value: true },
    { modality: "AB", label: "Approved Drug", value: false },
    { modality: "PR", label: "Small Molecule Binder", value: true },
  ],
};

describe("Open Targets target helpers", () => {
  it("builds ids", () => {
    expect(targetId(target)).toBe("ENSG00000012048");
    expect(targetSubjectId("ENSG00000012048")).toBe("opentargets.target:ENSG00000012048");
    expect(parseTargetSubjectId("opentargets.target:ENSG00000012048")).toBe("ENSG00000012048");
    expect(() => parseTargetSubjectId("opentargets.target:not valid")).toThrow(/expected id/);
  });

  it("maps target details to subjects", () => {
    const subject = subjectFromTarget(config, target, "2026-05-30T05:40:00Z");
    expect(subject.id).toBe("opentargets.target:ENSG00000012048");
    expect(subject.kind).toBe("opentargets.target");
    expect(subject.title).toBe("BRCA1");
    expect(subject.status).toBe("done");
    expect(subject.native_status).toBe("protein-coding");
    expect(subject.priority).toBe(2);
    expect(subject.url).toBe("https://platform.opentargets.org/target/ENSG00000012048");
    expect(subject.custom?.location).toBe("17:43044292-43170245:-");
    expect(subject.custom?.tractability_true).toEqual(["SM:Druggable Family", "PR:Small Molecule Binder"]);
  });

  it("maps search hits to lightweight subjects", () => {
    const subject = subjectFromTarget(config, searchHit, "2026-05-30T05:40:00Z");
    expect(subject.title).toBe("BRCA1");
    expect(subject.description).toBe("BRCA1 DNA repair associated");
    expect(subject.status).toBe("ready");
    expect(subject.native_status).toBe("target-search-hit");
    expect(subject.assignee).toBe("target");
  });

  it("extracts target fields", () => {
    expect(titleFromTarget(target)).toBe("BRCA1");
    expect(descriptionFromTarget(target)).toBe("BRCA1 DNA repair associated | protein_coding | 17:43044292-43170245:-");
    expect(locationFromTarget(target)).toBe("17:43044292-43170245:-");
    expect(openTargetsUrl(target)).toBe("https://platform.opentargets.org/target/ENSG00000012048");
    expect(nativeStatus(target)).toBe("protein-coding");
    expect(statusFromTarget({ id: "ENSG1" })).toBe("ready");
    expect(priorityFromTarget({ ...target, biotype: "lncRNA" })).toBe(3);
    expect(priorityFromTarget({ id: "x" })).toBe(4);
    expect(tractabilityLabels(target)).toEqual(["SM:Druggable Family", "PR:Small Molecule Binder"]);
  });

  it("labels and filters targets", () => {
    expect(labelsFromTarget(target)).toEqual([
      "opentargets",
      "target",
      "protein-coding",
      "target-id:ensg00000012048",
      "biotype:protein-coding",
      "chromosome:17",
      "tractability:sm-druggable-family",
      "tractability:pr-small-molecule-binder",
    ]);
    expect(matchesConfiguredFilters({ ...config, localQuery: "dna repair" }, target)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, localQuery: "does-not-match" }, target)).toBe(false);
    expect(matchesFilters(config, target, { labels_all: ["opentargets", "biotype:protein-coding"] })).toBe(true);
  });

  it("normalizes GraphQL responses", () => {
    expect(searchHitsFromResponse({ data: { search: { hits: [searchHit], total: 1 } } })).toEqual([searchHit]);
    expect(targetFromResponse({ data: { target } }, "ENSG00000012048")).toEqual(target);
    expect(graphQLErrorMessage([{ message: "bad query" }])).toBe("bad query");
    expect(() => searchHitsFromResponse({ errors: [{ message: "bad query" }] })).toThrow(/bad query/);
    expect(() => targetFromResponse({ data: { target: null } }, "missing")).toThrow(/not found/);
  });
});
