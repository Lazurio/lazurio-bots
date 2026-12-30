// show_html can first draw a page in a headless Chrome that upstream starts for itself. The Environment has one browser, so no
// such Chrome is ever found here, and a bot is not offered the check. It can look at a page in the Environment browser.
import { layerOn } from "../../shared/lazurio/areas.ts";

export const lazurioPageCheckOff = (): boolean => layerOn();

/** What upstream's description says about the check; layer.test.ts fails when upstream rewords it. */
export const PAGE_CHECK = " check: true returns its picture, height and console errors, unshown (width 390: a phone); then show it by check_id.";

type Tool = { name: string; description?: string; inputSchema?: unknown };
export function withoutPageCheck<T extends Tool>(tool: T): T {
  const schema = tool.inputSchema as { properties?: Record<string, unknown> } | undefined;
  if (tool.name !== "show_html" || !schema?.properties?.check) return tool;
  const { check: _check, check_id: _id, width: _width, ...properties } = schema.properties;
  return { ...tool, description: tool.description?.replace(PAGE_CHECK, ""), inputSchema: { ...schema, properties } };
}
