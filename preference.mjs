// Keep the model's interpretation separate from the operator's decision.
// The model cannot confirm its own priority or supply a new plan.
import {reviewOrder} from './workorder.mjs'

export const preferences=Object.freeze(['少换板','少接线','失联时更好排查'])

// Clipboard presentation only. Never extract an object from surrounding
// prose or repair its contents. Historical scoring uses checkPreference.
export function checkPastedPreference(order,raw,confirmed) {
  const wrapped=typeof raw==='string' && raw.length<=320 &&
    /^[ \t\r\n]*```(?:json)?[ \t]*\r?\n([^`]+)\r?\n[ \t]*```[ \t\r\n]*$/i.exec(raw)
  const reply=wrapped?wrapped[1]:raw
  return {...checkPreference(order,reply,confirmed),wrapped:!!wrapped}
}

export function checkPreference(order,reply,confirmed) {
  const review=reviewOrder(order,reply)
  if(review.status!=='review')return {...review,proposed:null,approved:null}
  const proposed=JSON.parse(reply).priority
  const result={review,proposed,approved:null}
  if(!Number.isInteger(confirmed) || confirmed<1 || confirmed>preferences.length)
    return {...result,status:'confirm'}

  // Score the already-computed, eligible candidates under the chosen priority.
  // This calls the same verifier without executing, altering or resubmitting the reply.
  const decisions=order.feasible.map(choice=>reviewOrder(order,
    JSON.stringify({ticket:order.ticket,choice,priority:confirmed})))
  const passed=decisions.filter(v=>v.status==='review')
  if(passed.length!==1)return {...result,status:'rejected',reason:'没有可唯一复核的方案，请重新比较。'}
  const approved=passed[0].choice
  return {...result,status:proposed===confirmed?'agreed':'corrected',approved,confirmed}
}
