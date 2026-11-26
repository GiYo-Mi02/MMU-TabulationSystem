// Compatibility name retained for the existing screens. Every request is local.
const judgeSessions = new Map();
export async function request(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof Blob)
        ? { "Content-Type": "application/json" }
        : {}),
      ...options.headers,
    },
    body:
      options.body &&
      !(options.body instanceof Blob) &&
      typeof options.body !== "string"
        ? JSON.stringify(options.body)
        : options.body,
    signal: options.signal || AbortSignal.timeout(10000),
  });
  const value = await response.json();
  if (!response.ok)
    throw Object.assign(
      new Error(
        value.error?.message || "The local server could not be reached.",
      ),
      { status: response.status },
    );
  return value;
}
function query(table) {
  const spec = { table, filters: [], orders: [] };
  let signal;
  const chain = {
    select(fields = "*", options = {}) {
      spec.fields = fields;
      spec.head = Boolean(options.head);
      return chain;
    },
    eq(field, value) {
      spec.filters.push([field, "eq", value]);
      return chain;
    },
    neq(field, value) {
      spec.filters.push([field, "neq", value]);
      return chain;
    },
    in(field, value) {
      spec.filters.push([field, "in", value]);
      return chain;
    },
    order(field, { ascending = true } = {}) {
      spec.orders.push([field, ascending]);
      return chain;
    },
    limit(value) {
      spec.limit = value;
      return chain;
    },
    range(start, end) {
      spec.range = [start, end];
      return chain;
    },
    single() {
      spec.single = "required";
      return chain;
    },
    maybeSingle() {
      spec.single = "optional";
      return chain;
    },
    abortSignal(value) {
      signal = value;
      return chain;
    },
    insert(payload) {
      spec.action = "insert";
      spec.payload = payload;
      return chain;
    },
    upsert(payload, { onConflict = "id" } = {}) {
      spec.action = "upsert";
      spec.payload = payload;
      spec.onConflict = onConflict;
      return chain;
    },
    update(payload) {
      spec.action = "update";
      spec.payload = payload;
      return chain;
    },
    delete() {
      spec.action = "delete";
      return chain;
    },
    then(resolve, reject) {
      return request("/query", { method: "POST", body: spec, signal })
        .catch((error) => ({ data: null, error, count: 0 }))
        .then(resolve, reject);
    },
  };
  return chain;
}
const channels = new Set();
let stream = null;
let poll = null;
function notify(payload = { table: "*", eventType: "REFRESH" }) {
  for (const channel of channels)
    for (const { filter, callback } of channel.handlers)
      if (
        payload.table === "*" ||
        !filter.table ||
        filter.table === payload.table
      )
        callback(payload);
}
function disconnect(channel) {
  channels.delete(channel);
  if (!channels.size) {
    stream?.close();
    stream = null;
    clearInterval(poll);
    poll = null;
  }
}
function connect() {
  if (stream || !channels.size) return;
  stream = new EventSource("/api/events");
  const connection = stream;
  stream.onmessage = (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    notify(payload);
  };
  // Recover missed changes without putting every screen into a refresh cycle.
  let lastVersion = null;
  let reachable = true;
  let checking = false;
  const check = async () => {
    if (checking) return;
    checking = true;
    try {
      const health = await request("/health", {
        signal: AbortSignal.timeout(4000),
      });
      if (stream !== connection) return;
      const version =
        health.generation && health.revision !== undefined
          ? `${health.generation}:${health.revision}`
          : null;
      const changed =
        lastVersion !== null && version !== null && version !== lastVersion;
      const recovered = !reachable;
      lastVersion = version;
      reachable = true;
      if (changed || recovered) notify();
    } catch {
      if (stream === connection) reachable = false;
    } finally {
      checking = false;
    }
  };
  stream.onerror = () => {
    reachable = false;
  };
  check();
  poll = setInterval(check, 5000);
}
export const supabase = {
  from: query,
  channel() {
    const channel = {
      handlers: [],
      on(_type, filter, callback) {
        channel.handlers.push({ filter, callback });
        return channel;
      },
      subscribe() {
        channels.add(channel);
        connect();
        return channel;
      },
      unsubscribe() {
        disconnect(channel);
      },
    };
    return channel;
  },
  removeChannel: disconnect,
  async workspace(token) {
    if (!judgeSessions.has(token)) {
      const session = await request("/judge/session", {
        method: "POST",
        body: { token },
      });
      judgeSessions.set(token, session.token);
    }
    try {
      return await request("/judge/workspace", {
        headers: { Authorization: `Bearer ${judgeSessions.get(token)}` },
      });
    } catch (error) {
      if (error.status === 401) {
        judgeSessions.delete(token);
      }
      throw error;
    }
  },
  submitScorecard: (body, token) =>
    request("/scorecards", {
      method: "POST",
      body,
      headers: { Authorization: `Bearer ${judgeSessions.get(token) || ""}` },
    }),
  assistance: (cancel, token) =>
    request("/judge/assistance", {
      method: "POST",
      body: { cancel },
      headers: { Authorization: `Bearer ${judgeSessions.get(token) || ""}` },
    }),
  standings: (publicView = false) =>
    request(`/standings${publicView ? "?public=true" : ""}`),
  batch: (operations) =>
    request("/admin/batch", { method: "POST", body: { operations } }),
  saveCategory: (body) => request("/admin/category", { method: "POST", body }),
  assignJudges: (body) =>
    request("/admin/assignments", { method: "POST", body }),
};
