// src/lib/chat-ws.ts
import type { IncomingMessage, Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { verifySessionToken } from './password.ts';
import { SESSION_COOKIE_NAME } from '../middleware/auth.ts';
import type { TeamChatMessage } from '../types.ts';

interface AuthenticatedSocket extends WebSocket {
  userId?: string;
  userRoleId?: string;
  isAlive?: boolean;
}

const clients = new Set<AuthenticatedSocket>();

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

async function resolveActiveUserFromSessionToken(token: string | undefined | null) {
  if (!token || typeof token !== 'string' || !token.startsWith('session:')) {
    return null;
  }
  const userId = verifySessionToken(token);
  if (!userId) return null;

  const rows = await db
    .select({
      id: users.id,
      roleId: users.roleId,
      isActive: users.isActive,
      registrationStatus: users.registrationStatus,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (rows.length === 0) return null;
  const user = rows[0];
  if (!user.isActive || user.registrationStatus !== 'APPROVED' || !user.roleId) {
    return null;
  }
  return { id: user.id, roleId: user.roleId };
}

export function attachChatWebSocketServer(server: HttpServer) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 64 * 1024, // Control frames & AUTH payloads only; messages/files upload over REST
  });

  server.on('upgrade', async (req: IncomingMessage, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname !== '/ws/chat') {
      return; // Leave other upgrade paths untouched
    }

    try {
      const cookies = parseCookieHeader(req.headers.cookie);
      const cookieUser = await resolveActiveUserFromSessionToken(cookies[SESSION_COOKIE_NAME]);

      wss.handleUpgrade(req, socket, head, (ws) => {
        const client = ws as AuthenticatedSocket;
        client.isAlive = true;

        if (cookieUser) {
          client.userId = cookieUser.id;
          client.userRoleId = cookieUser.roleId;
          clients.add(client);
          client.send(JSON.stringify({ type: 'AUTH_OK', userId: cookieUser.id }));
        } else {
          // Wait briefly for explicit { type: 'AUTH', token } frame from Bearer-authenticated clients
          const authTimeout = setTimeout(() => {
            if (!client.userId && client.readyState === WebSocket.OPEN) {
              client.close(4001, 'AUTH_REQUIRED');
            }
          }, 5000);

          client.on('close', () => clearTimeout(authTimeout));
        }

        client.on('pong', () => {
          client.isAlive = true;
        });

        client.on('message', async (raw) => {
          try {
            const payload = JSON.parse(raw.toString('utf8'));
            if (payload?.type === 'AUTH' && typeof payload.token === 'string') {
              const user = await resolveActiveUserFromSessionToken(payload.token);
              if (!user) {
                client.close(4003, 'AUTH_INVALID');
                return;
              }
              client.userId = user.id;
              client.userRoleId = user.roleId;
              clients.add(client);
              if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify({ type: 'AUTH_OK', userId: user.id }));
              }
            } else if (payload?.type === 'PING' && client.readyState === WebSocket.OPEN) {
              client.send(JSON.stringify({ type: 'PONG' }));
            }
          } catch {
            // Ignore malformed client frames
          }
        });

        client.on('close', () => {
          clients.delete(client);
        });

        client.on('error', () => {
          clients.delete(client);
        });
      });
    } catch {
      socket.destroy();
    }
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (client.isAlive === false) {
        clients.delete(client);
        client.terminate();
        continue;
      }
      client.isAlive = false;
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 30000);

  wss.on('close', () => clearInterval(heartbeat));

  return wss;
}

export function getOnlineChatUserIds(): Set<string> {
  const online = new Set<string>();
  for (const client of clients) {
    if (client.userId && client.readyState === WebSocket.OPEN) {
      online.add(client.userId);
    }
  }
  return online;
}

export function broadcastChatMessage(message: TeamChatMessage) {
  const frame = JSON.stringify({
    type: 'CHAT_MESSAGE_CREATED',
    message,
  });
  for (const client of clients) {
    if (!client.userId || client.readyState !== WebSocket.OPEN) continue;
    if (message.recipientId) {
      if (client.userId !== message.senderId && client.userId !== message.recipientId) {
        continue;
      }
    }
    client.send(frame);
  }
}
