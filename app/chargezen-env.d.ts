// Adds the Chargezen variables to Hydrogen's global Env type, so `context.env.CHARGEZEN_KEY_ID`
// type-checks. Set the values in Oxygen's environment variables (or .env for `shopify hydrogen dev`).
declare global {
  interface Env {
    CHARGEZEN_KEY_ID: string;
    CHARGEZEN_API_KEY: string;
    CHARGEZEN_API_BASE_URL?: string;
  }
}

export {};
