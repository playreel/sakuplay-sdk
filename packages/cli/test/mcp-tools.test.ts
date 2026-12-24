import { describe, expect, it } from 'vitest';
import { handleMcpLine, mcpTools } from '../src/mcp.js';

describe('MCP tools', () => {
  it('have one name each', () => {
    const names = mcpTools.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('say in the listing which calls only read and which cannot be undone', async () => {
    const io = {} as Parameters<typeof handleMcpLine>[0];
    const line = await handleMcpLine(io, '{"jsonrpc":"2.0","id":1,"method":"tools/list"}');
    const { result } = JSON.parse(line ?? '') as {
      result: { tools: { name: string; annotations: Record<string, boolean> }[] };
    };
    const hints = new Map(result.tools.map((tool) => [tool.name, tool.annotations]));
    expect(hints.get('games_insights')).toEqual({ readOnlyHint: true, destructiveHint: false });
    expect(hints.get('games_hide')).toEqual({ readOnlyHint: false, destructiveHint: false });
    expect(hints.get('games_delete')).toEqual({ readOnlyHint: false, destructiveHint: true });
  });

  it('that delete say so and ask for a confirmation', () => {
    const deleting = mcpTools.filter((tool) => tool.effect === 'delete');
    expect(deleting.map((tool) => tool.name).toSorted()).toEqual([
      'account_delete',
      'comments_remove',
      'games_delete',
      'reels_delete',
    ]);
    for (const tool of deleting) {
      expect(tool.description).toContain('PERMANENT, cannot be undone');
      expect(tool.fields.confirmation?.optional).toBeUndefined();
    }
  });
});
