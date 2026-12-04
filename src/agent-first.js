// The bridge has to exist before any component connects, so this module is the runtime's first import.
import { createAgent } from "@ui-sdk/web/agent"

const agent = createAgent()

export { agent }
