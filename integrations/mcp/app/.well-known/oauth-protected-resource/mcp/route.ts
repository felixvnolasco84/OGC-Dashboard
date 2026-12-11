import { metadataCorsHandler, protectedResourceMetadataHandler } from "@clerk/mcp-tools/next";
import { oauthOptions } from "../../../../lib/config.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return protectedResourceMetadataHandler(oauthOptions())(request);
}

export const OPTIONS = metadataCorsHandler();
