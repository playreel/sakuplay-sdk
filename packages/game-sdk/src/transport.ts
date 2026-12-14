export interface Transport {
  readonly name: 'expo' | 'web';
  send(text: string): void;
  accepts(source: unknown): boolean;
}

interface Poster {
  postMessage(message: string, ...rest: unknown[]): void;
}

export interface StyledDocument {
  documentElement: { style: { setProperty(name: string, value: string): void } };
}

export interface HostWindow {
  ReactNativeWebView?: Poster | undefined;
  parent?: unknown;
  document?: StyledDocument | undefined;
  addEventListener(
    type: 'message',
    listener: (event: { data: unknown; source?: unknown }) => void,
  ): void;
}

function canPost(value: unknown): value is Poster {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { postMessage?: unknown }).postMessage === 'function'
  );
}

function expoTransport(poster: Poster, self: HostWindow): Transport {
  return {
    name: 'expo',
    send: (text) => poster.postMessage(text),
    accepts: (source) => source === null || source === undefined || source === self,
  };
}

export function detectTransport(self: HostWindow): Transport | undefined {
  if (canPost(self.ReactNativeWebView)) return expoTransport(self.ReactNativeWebView, self);
  const { parent } = self;
  if (parent !== self && canPost(parent)) {
    return {
      name: 'web',
      send: (text) => parent.postMessage(text, '*'),
      accepts: (source) => source === parent,
    };
  }
  return undefined;
}
