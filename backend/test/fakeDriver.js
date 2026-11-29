// A tiny in-memory stand-in for the MongoDB driver's Collection API. Real Mongoose (schemas,
// validation, casting, populate) runs on top of it, so tests exercise the real application code
// without needing a MongoDB server. Supports the subset of query/update operators the app uses.
const isOid = (v) => v && typeof v === 'object' && v._bsontype === 'ObjectId';
const isBuf = (v) => Buffer.isBuffer(v) || (v && v._bsontype === 'Binary');

function clone(v) {
  if (v === null || v === undefined) return v;
  if (isOid(v)) return v;
  if (v instanceof Date) return new Date(v.getTime());
  if (Buffer.isBuffer(v)) return Buffer.from(v);
  if (v && v._bsontype === 'Binary') return Buffer.from(v.buffer);
  if (Array.isArray(v)) return Array.from(v).map(clone); // Array.from drops Mongoose's array subclass
  if (typeof v === 'object' && typeof v.toBSON === 'function') return clone(v.toBSON());
  if (typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v)) out[k] = clone(v[k]);
    return out;
  }
  return v;
}

const norm = (v) => (isOid(v) ? v.toHexString() : v instanceof Date ? v.getTime() : v);

function getPath(obj, path) {
  const parts = path.split('.');
  let cur = [obj];
  for (const p of parts) {
    const next = [];
    for (const c of cur) {
      if (c === null || c === undefined) continue;
      if (Array.isArray(c) && !/^\d+$/.test(p)) c.forEach((e) => e && next.push(e[p]));
      else next.push(c[p]);
    }
    cur = next;
  }
  return cur;
}

function valuesOf(doc, path) {
  const out = [];
  getPath(doc, path).forEach((v) => (Array.isArray(v) ? (out.push(v), v.forEach((e) => out.push(e))) : out.push(v)));
  return out;
}

function condMatch(vals, cond) {
  const eq = (a, b) => norm(a) === norm(b);
  if (cond instanceof RegExp) return vals.some((v) => typeof v === 'string' && cond.test(v));
  if (cond && typeof cond === 'object' && !isOid(cond) && !(cond instanceof Date) && !Array.isArray(cond)
      && Object.keys(cond).some((k) => k.startsWith('$'))) {
    return Object.entries(cond).every(([op, arg]) => {
      switch (op) {
        case '$eq': return vals.some((v) => eq(v, arg));
        case '$ne': return !vals.some((v) => eq(v, arg));
        case '$in': return vals.some((v) => arg.some((a) => (a instanceof RegExp ? typeof v === 'string' && a.test(v) : eq(v, a))));
        case '$nin': return !vals.some((v) => arg.some((a) => eq(v, a)));
        case '$gt': return vals.some((v) => v !== undefined && v !== null && norm(v) > norm(arg));
        case '$gte': return vals.some((v) => v !== undefined && v !== null && norm(v) >= norm(arg));
        case '$lt': return vals.some((v) => v !== undefined && v !== null && norm(v) < norm(arg));
        case '$lte': return vals.some((v) => v !== undefined && v !== null && norm(v) <= norm(arg));
        case '$exists': return arg ? vals.some((v) => v !== undefined) : vals.every((v) => v === undefined);
        case '$regex': return vals.some((v) => typeof v === 'string' && new RegExp(arg, cond.$options || '').test(v));
        case '$options': return true;
        case '$size': return vals.some((v) => Array.isArray(v) && v.length === arg);
        default: throw new Error(`fakeDriver: unsupported operator ${op}`);
      }
    });
  }
  return vals.some((v) => eq(v, cond)) || (cond === null && vals.every((v) => v === undefined || v === null));
}

function matches(doc, filter) {
  return Object.entries(filter || {}).every(([k, cond]) => {
    if (k === '$and') return cond.every((f) => matches(doc, f));
    if (k === '$or') return cond.some((f) => matches(doc, f));
    if (k === '$nor') return !cond.some((f) => matches(doc, f));
    return condMatch(valuesOf(doc, k), cond);
  });
}

function setPath(obj, path, val) {
  const parts = path.split('.');
  let cur = obj;
  parts.slice(0, -1).forEach((p, i) => {
    if (cur[p] === undefined || cur[p] === null) cur[p] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    cur = cur[p];
  });
  cur[parts[parts.length - 1]] = val;
}

function unsetPath(obj, path) {
  const parts = path.split('.');
  let cur = obj;
  for (const p of parts.slice(0, -1)) { cur = cur && cur[p]; if (!cur) return; }
  delete cur[parts[parts.length - 1]];
}

function applyUpdate(doc, update) {
  for (const [op, spec] of Object.entries(update)) {
    for (const [path, val] of Object.entries(spec)) {
      const cur = getPath(doc, path)[0];
      switch (op) {
        case '$set': setPath(doc, path, clone(val)); break;
        case '$unset': unsetPath(doc, path); break;
        case '$inc': setPath(doc, path, (cur || 0) + val); break;
        case '$push': {
          const arr = Array.isArray(cur) ? cur : [];
          const items = val && val.$each ? val.$each : [val];
          setPath(doc, path, [...arr, ...items.map(clone)]);
          break;
        }
        case '$addToSet': {
          const arr = Array.isArray(cur) ? cur : [];
          const items = val && val.$each ? val.$each : [val];
          items.forEach((i) => { if (!arr.some((a) => norm(a) === norm(i))) arr.push(clone(i)); });
          setPath(doc, path, arr);
          break;
        }
        case '$pull': {
          const arr = Array.isArray(cur) ? cur : [];
          setPath(doc, path, arr.filter((a) => !(typeof val === 'object' && !isOid(val) ? matches(a, val) : norm(a) === norm(val))));
          break;
        }
        case '$setOnInsert': break;
        default: throw new Error(`fakeDriver: unsupported update operator ${op}`);
      }
    }
  }
}

function project(doc, projection) {
  if (!projection || !Object.keys(projection).length) return clone(doc);
  const keys = Object.keys(projection).filter((k) => k !== '_id');
  const inclusive = keys.some((k) => projection[k]);
  const out = {};
  if (inclusive) {
    keys.forEach((k) => { if (doc[k.split('.')[0]] !== undefined) out[k.split('.')[0]] = clone(doc[k.split('.')[0]]); });
    if (projection._id !== 0 && projection._id !== false) out._id = doc._id;
  } else {
    Object.keys(doc).forEach((k) => { if (!keys.includes(k)) out[k] = clone(doc[k]); });
    if (projection._id === 0) delete out._id;
  }
  return out;
}

function sorter(sort) {
  const entries = Object.entries(sort || {});
  return (a, b) => {
    for (const [k, dir] of entries) {
      const x = norm(getPath(a, k)[0]); const y = norm(getPath(b, k)[0]);
      if (x === y) continue;
      return (x > y ? 1 : -1) * (dir === -1 || dir === 'desc' ? -1 : 1);
    }
    return 0;
  };
}

class FakeCollection {
  constructor(name) { this.name = name; this.docs = []; }

  _select(filter, options = {}) {
    let list = this.docs.filter((d) => matches(d, filter));
    if (options.sort) list = list.sort(sorter(options.sort));
    if (options.skip) list = list.slice(options.skip);
    if (options.limit) list = list.slice(0, options.limit);
    return list;
  }

  find(filter, options = {}) {
    const rows = this._select(filter, options).map((d) => project(d, options.projection));
    return { toArray: async () => rows, [Symbol.asyncIterator]: async function* () { yield* rows; } };
  }

  async findOne(filter, options = {}) {
    const d = this._select(filter, { ...options, limit: 1 })[0];
    return d ? project(d, options.projection) : null;
  }

  async countDocuments(filter) { return this.docs.filter((d) => matches(d, filter)).length; }
  async estimatedDocumentCount() { return this.docs.length; }

  async insertOne(doc) {
    this.docs.push(clone(doc));
    return { acknowledged: true, insertedId: doc._id };
  }

  async insertMany(docs) {
    docs.forEach((d) => this.docs.push(clone(d)));
    return { acknowledged: true, insertedCount: docs.length, insertedIds: docs.map((d) => d._id) };
  }

  async updateOne(filter, update, options = {}) {
    if (options.upsert) throw new Error('fakeDriver: upsert not supported');
    const d = this._select(filter, { limit: 1 })[0];
    if (!d) return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 0 };
    applyUpdate(d, update);
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1, upsertedCount: 0 };
  }

  async updateMany(filter, update) {
    const list = this._select(filter);
    list.forEach((d) => applyUpdate(d, update));
    return { acknowledged: true, matchedCount: list.length, modifiedCount: list.length, upsertedCount: 0 };
  }

  async findOneAndUpdate(filter, update, options = {}) {
    const d = this._select(filter, { sort: options.sort, limit: 1 })[0];
    let result = null;
    if (d) {
      const before = clone(d);
      applyUpdate(d, update);
      result = options.returnDocument === 'after' ? project(d, options.projection) : project(before, options.projection);
    }
    return options.includeResultMetadata ? { value: result, ok: 1, lastErrorObject: { n: d ? 1 : 0 } } : result;
  }

  async deleteOne(filter) {
    const d = this._select(filter, { limit: 1 })[0];
    if (d) this.docs.splice(this.docs.indexOf(d), 1);
    return { acknowledged: true, deletedCount: d ? 1 : 0 };
  }

  async deleteMany(filter) {
    const before = this.docs.length;
    this.docs = this.docs.filter((d) => !matches(d, filter));
    return { acknowledged: true, deletedCount: before - this.docs.length };
  }

  async distinct(field, filter) {
    return [...new Set(this._select(filter).flatMap((d) => getPath(d, field)))];
  }

  async createIndex() { return 'fake'; }
  async createIndexes() { return []; }
  async indexes() { return []; }
}

function install(mongoose) {
  mongoose.set('bufferCommands', false);
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  const collections = {};
  for (const name of mongoose.modelNames()) {
    const model = mongoose.model(name);
    const fake = new FakeCollection(model.collection.name);
    collections[name] = fake;
    model.collection.collection = fake;
  }
  return collections;
}

module.exports = { install, FakeCollection };
