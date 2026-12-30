// Import only the operators supported by the playground. No scripts, writes or external collections.
import { Aggregator } from 'mingo/aggregator';
import { Context, ProcessingMode } from 'mingo/core';
import { $avg, $max, $min, $sum } from 'mingo/operators/accumulator';
import { $group, $limit, $match, $project, $skip, $sort } from 'mingo/operators/pipeline';
import {
  $all, $and, $elemMatch, $eq, $exists, $gt, $gte, $in, $lt, $lte, $ne, $nin, $nor, $not, $or, $size, $type,
} from 'mingo/operators/query';
import { sizeOf } from './documents.js';
import { queryStages } from './stages.js';

const query = { $all, $and, $elemMatch, $eq, $exists, $gt, $gte, $in, $lt, $lte, $ne, $nin, $nor, $not, $or, $size, $type };
const accumulator = { $avg, $max, $min, $sum };
const pipeline = { $group, $limit, $match, $project, $skip, $sort };
const options = {
  context: Context.init({ query, accumulator, pipeline }),
  processingMode: ProcessingMode.CLONE_INPUT,
  scriptEnabled: false,
};

export function runMongoQuery(documents, request) {
  const stages = queryStages(request);
  // Bound intermediate results too. No fan-out operators are registered.
  let rows = documents;
  for (const stage of stages) {
    if (stage.$count) {
      rows = rows.length ? [{ [stage.$count]: rows.length }] : [];
      continue;
    }
    rows = new Aggregator([stage], options).run(rows);
    if (stage.$group) {
      for (const row of rows) row._id ??= null;
      let bytes = 0;
      for (const row of rows) {
        bytes += sizeOf(JSON.stringify(row));
        if (bytes > 2 * 1024 * 1024) throw new Error('Group results exceed 2 MB. Use fewer fields or a smaller sample.');
      }
    }
  }
  return rows;
}
