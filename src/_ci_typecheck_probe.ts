// TEMPORARY — deliberately breaks the type check to prove the CI typecheck step
// catches real errors on a cold checkout (where route types are generated in CI).
// This file is reverted immediately after the failing run is confirmed.
export const _ciTypecheckProbe: number = "this is not a number";
