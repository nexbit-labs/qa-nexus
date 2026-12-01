# Examples

Copy one to `<your-repo>/.qa-nexus/config.json` after `/qa-nexus:qa-setup`, then adjust. Missing keys use `config/default.json`. All keys: [../docs/CONFIGURATION.md](../docs/CONFIGURATION.md). Never put real passwords in these files; `valueEnv` names an environment variable.

| File | Target | Run with |
|---|---|---|
| `web.config.json` | Web app on localhost with a login and an admin area; three browsers, three viewports | `/qa-nexus:qa-quick`, then `qa-full` |
| `android.config.json` | Android app; needs a booted emulator and a Maestro flow set | `/qa-nexus:qa-mobile` |
| `ios.config.json` | iOS app; needs a booted Simulator (Xcode) | `/qa-nexus:qa-mobile` |
| `fullstack.config.json` | Web + API with load test on localhost, token budget with hard limit, stricter gate | `/qa-nexus:qa-full` |

Android and iOS configs are identical on purpose: platform selection comes from discovery and the adapter, not from config. `allowLoadTest: true` in the fullstack example only works for hosts in `allowedHosts`.
