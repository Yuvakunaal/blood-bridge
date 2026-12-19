// Types for the agentic-web runtime's actions.js, which these tests import unchanged.
declare module "*/runtime/actions.js" {
  export function checkSchema(schema: unknown, depth?: number): void;
  export function validateData(schema: unknown, value: unknown, path?: string): void;
}
