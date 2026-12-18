import type { Ref } from "../src/contract.ts"

export type Basis = { unit: Ref, brief: string, conditions: string, verifier: string }
export type Candidate = { basis: Basis, maker: string, digest: string }
export type Review = {
  basis: Basis, candidate: string, reviewer: string, verdict: "pass" | "repair", evidence: string[]
}

type Comparison = {
  state: "waiting" | "stale" | "conflict" | "repair" | "matched"
  reason: string
}

function identity(value: unknown): boolean {
  return typeof value === "string" && value.length > 0 && value === value.trim()
}

function digest(value: unknown): boolean {
  return typeof value === "string" && /^[0-9a-f]{64}$/u.test(value)
}

function validBasis(basis: Basis): boolean {
  return basis !== null && typeof basis === "object"
    && basis.unit !== null && typeof basis.unit === "object"
    && identity(basis.unit.id) && Number.isSafeInteger(basis.unit.revision) && basis.unit.revision > 0
    && digest(basis.brief) && digest(basis.conditions) && identity(basis.verifier)
}

function sameBasis(current: Basis, submitted: Basis): boolean {
  return current.unit.id === submitted.unit.id && current.unit.revision === submitted.unit.revision
    && current.brief === submitted.brief && current.conditions === submitted.conditions
    && current.verifier === submitted.verifier
}

/** Compares attributed evidence against the supplied basis. A match confers no authority. */
export function compareReturn(current: Basis, candidate?: Candidate, review?: Review): Comparison {
  if (!validBasis(current)) return { state: "conflict", reason: "Current basis is invalid." }
  if (candidate === undefined) return { state: "waiting", reason: "Candidate is missing." }
  if (candidate === null || typeof candidate !== "object" || !validBasis(candidate.basis)
      || !identity(candidate.maker) || !digest(candidate.digest)) {
    return { state: "conflict", reason: "Candidate is invalid." }
  }
  if (!sameBasis(current, candidate.basis)) {
    return { state: "stale", reason: "Candidate basis differs from the current basis." }
  }
  if (candidate.maker === current.verifier) {
    return { state: "conflict", reason: "The named verifier also made the candidate." }
  }
  if (review === undefined) return { state: "waiting", reason: "Review is missing." }
  if (review === null || typeof review !== "object" || !validBasis(review.basis)
      || !digest(review.candidate) || !identity(review.reviewer)
      || (review.verdict !== "pass" && review.verdict !== "repair")) {
    return { state: "conflict", reason: "Review is invalid." }
  }
  if (!sameBasis(current, review.basis)) {
    return { state: "stale", reason: "Review basis differs from the current basis." }
  }
  if (review.reviewer !== current.verifier) {
    return { state: "conflict", reason: "Reviewer differs from the named verifier." }
  }
  if (review.candidate !== candidate.digest) {
    return { state: "conflict", reason: "Review references a different candidate." }
  }
  const evidence = review.evidence
  if (evidence === undefined) return { state: "waiting", reason: "Review evidence is missing." }
  if (!Array.isArray(evidence)) return { state: "conflict", reason: "Review evidence is invalid." }
  if (evidence.length === 0) return { state: "waiting", reason: "Review evidence is missing." }
  for (let index = 0; index < evidence.length; index += 1) {
    const entry = evidence[index]
    if (typeof entry !== "string" || entry.trim().length === 0) {
      return { state: "conflict", reason: "Review evidence contains an invalid entry." }
    }
  }
  if (review.verdict === "repair") {
    return { state: "repair", reason: "The independent review calls for repair." }
  }
  return { state: "matched", reason: "Independent review evidence aligns with the current basis and candidate." }
}
