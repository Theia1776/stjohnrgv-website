import { draftGate } from "../_draft-gate";

export const onRequest = (context: Parameters<typeof draftGate>[0]) =>
  draftGate(context, "/preview/orthodox-vs-protestant/");
