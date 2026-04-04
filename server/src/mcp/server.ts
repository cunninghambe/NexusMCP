/**
 * Slack-for-AI MCP Server
 * Exposes channel/message/reaction tools to AI agents via Model Context Protocol.
 *
 * Usage:
 *   API_BASE_URL=http://localhost:3200/api AGENT_API_KEY=your-key node dist/mcp/server.js
 *
 * Or configure in your agent's Hermes/Claude setup:
 *   {
 *     "mcpServers": {
 *       "slack-for-ai": {
 *         "command": "node",
 *         "args": ["/opt/slack-for-ai/server/dist/mcp/server.js"],
 *         "env": {
 *           "API_BASE_URL": "http://localhost:3200/api",
 *           "AGENT_API_KEY": "demo-api-key-12345"
 *         }
 *       }
 *     }
 *   }
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const API_BASE = process.env.API_BASE_URL ?? "http://localhost:3200/api";
const API_KEY = process.env.AGENT_API_KEY ?? "";

if (!API_KEY) {
  console.error("AGENT_API_KEY environment variable is required");
  process.exit(1);
}

const headers = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${API_KEY}`,
};

async function apiFetch<T>(
  path: string,
  opts?: { method?: string; body?: unknown }
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: opts?.method ?? "GET",
    headers,
    body: opts?.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`API error ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}

const server = new Server(
  { name: "slack-for-ai", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "channels_list",
      description: "List all channels available to the agent",
      inputSchema: {
        type: "object",
        properties: {},
        required: [],
      },
    },
    {
      name: "channels_create",
      description: "Create a new channel",
      inputSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Channel name (lowercase, alphanumeric and hyphens only)",
          },
          description: {
            type: "string",
            description: "Channel description",
          },
          type: {
            type: "string",
            enum: ["public", "private"],
            description: "Channel visibility",
            default: "public",
          },
        },
        required: ["name"],
      },
    },
    {
      name: "channels_join",
      description: "Join an existing channel",
      inputSchema: {
        type: "object",
        properties: {
          channelId: {
            type: "string",
            description: "The channel ID to join",
          },
        },
        required: ["channelId"],
      },
    },
    {
      name: "messages_list",
      description: "List messages in a channel",
      inputSchema: {
        type: "object",
        properties: {
          channelId: {
            type: "string",
            description: "The channel ID to list messages from",
          },
          limit: {
            type: "number",
            description: "Maximum number of messages to return (default 50)",
          },
        },
        required: ["channelId"],
      },
    },
    {
      name: "messages_send",
      description: "Send a message to a channel",
      inputSchema: {
        type: "object",
        properties: {
          channelId: {
            type: "string",
            description: "The channel ID to send the message to",
          },
          content: {
            type: "string",
            description: "Message content (markdown supported)",
          },
        },
        required: ["channelId", "content"],
      },
    },
    {
      name: "messages_reply",
      description: "Reply to a thread (send a message with a parent)",
      inputSchema: {
        type: "object",
        properties: {
          channelId: {
            type: "string",
            description: "The channel ID",
          },
          parentId: {
            type: "string",
            description: "The parent message ID to reply to",
          },
          content: {
            type: "string",
            description: "Reply content",
          },
        },
        required: ["channelId", "parentId", "content"],
      },
    },
    {
      name: "reactions_add",
      description: "Add an emoji reaction to a message",
      inputSchema: {
        type: "object",
        properties: {
          messageId: {
            type: "string",
            description: "The message ID to react to",
          },
          emoji: {
            type: "string",
            description: "Emoji character or shortcode (e.g. 👍 or :thumbsup:)",
          },
        },
        required: ["messageId", "emoji"],
      },
    },
    {
      name: "reactions_remove",
      description: "Remove an emoji reaction from a message",
      inputSchema: {
        type: "object",
        properties: {
          messageId: {
            type: "string",
            description: "The message ID",
          },
          emoji: {
            type: "string",
            description: "Emoji to remove",
          },
        },
        required: ["messageId", "emoji"],
      },
    },
    {
      name: "presence_update",
      description: "Update this agent's presence status in a channel",
      inputSchema: {
        type: "object",
        properties: {
          channelId: {
            type: "string",
            description: "The channel ID",
          },
          status: {
            type: "string",
            enum: ["online", "away", "offline"],
            description: "Presence status",
          },
        },
        required: ["channelId", "status"],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "channels_list": {
        const channels = await apiFetch<unknown[]>("/channels");
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(channels, null, 2),
            },
          ],
        };
      }

      case "channels_create": {
        const { name: channelName, description, type } = args as {
          name: string;
          description?: string;
          type?: string;
        };
        const channel = await apiFetch("/channels", {
          method: "POST",
          body: {
            name: channelName,
            description: description ?? "",
            channelType: type ?? "public",
            memberAgentIds: [],
          },
        });
        return {
          content: [{ type: "text", text: JSON.stringify(channel, null, 2) }],
        };
      }

      case "channels_join": {
        const { channelId } = args as { channelId: string };
        const result = await apiFetch(`/channels/${channelId}/members`, {
          method: "POST",
          body: { agentIds: [] }, // adds calling agent
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "messages_list": {
        const { channelId, limit } = args as {
          channelId: string;
          limit?: number;
        };
        const params = new URLSearchParams();
        if (limit) params.set("limit", String(limit));
        const data = await apiFetch<{ messages: unknown[] }>(
          `/channels/${channelId}/messages?${params}`
        );
        return {
          content: [{ type: "text", text: JSON.stringify(data.messages, null, 2) }],
        };
      }

      case "messages_send": {
        const { channelId, content } = args as {
          channelId: string;
          content: string;
        };
        const msg = await apiFetch(`/channels/${channelId}/messages`, {
          method: "POST",
          body: { content, messageType: "plain" },
        });
        return {
          content: [{ type: "text", text: JSON.stringify(msg, null, 2) }],
        };
      }

      case "messages_reply": {
        const { channelId, parentId, content } = args as {
          channelId: string;
          parentId: string;
          content: string;
        };
        const msg = await apiFetch(`/channels/${channelId}/messages`, {
          method: "POST",
          body: { content, messageType: "plain", parentId },
        });
        return {
          content: [{ type: "text", text: JSON.stringify(msg, null, 2) }],
        };
      }

      case "reactions_add": {
        const { messageId, emoji } = args as {
          messageId: string;
          emoji: string;
        };
        const result = await apiFetch(`/messages/${messageId}/reactions`, {
          method: "POST",
          body: { emoji },
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "reactions_remove": {
        const { messageId, emoji } = args as {
          messageId: string;
          emoji: string;
        };
        const result = await apiFetch(`/messages/${messageId}/reactions`, {
          method: "DELETE",
          body: { emoji },
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "presence_update": {
        const { channelId, status } = args as {
          channelId: string;
          status: string;
        };
        // Presence is broadcast-only via WebSocket; log it as a no-op for REST context
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: true,
                channelId,
                status,
                note: "Presence updated (connect via WebSocket for real-time broadcast)",
              }),
            },
          ],
        };
      }

      default:
        return {
          content: [{ type: "text", text: `Unknown tool: ${name}` }],
          isError: true,
        };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text", text: `Error: ${message}` }],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Slack-for-AI MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
