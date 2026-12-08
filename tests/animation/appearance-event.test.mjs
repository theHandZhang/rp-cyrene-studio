import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePerformanceEvent, dispatchPerformanceEvent, validatePerformanceRequest } from '../../src/animation/performance-event.js';
import { ExpressionController, EXPRESSION_IDS } from '../../src/animation/expression-controller.js';
import { ActionFaceController } from '../../src/animation/action-face-controller.js';

test('blush-only and combined events use detached validated channel patches', () => {
  const input={expression:'shy',posture:'think',blush:{face:{mode:'manual',value:0},ears:{mode:'manual',value:.4}}};
  const parsed=parsePerformanceEvent(input); assert.deepEqual(parsed,input); parsed.blush.face.value=1;
  assert.equal(input.blush.face.value,0);
  assert.deepEqual(parsePerformanceEvent({blush:{ears:{mode:'manual',value:.7}}}),{blush:{ears:{mode:'manual',value:.7}}});
});
test('auto, malformed second channel and missing blush handler cannot partially apply an event', () => {
  const calls=[]; const h={setExpression:id=>calls.push(id),setPosture:id=>calls.push(id),triggerWink:()=>calls.push('wink'),setBlush:value=>calls.push(value)};
  for (const blush of [{face:{mode:'manual',value:.4},ears:{mode:'manual',value:2}},
    {face:{mode:'manual',value:.4},ears:{mode:'auto'}}, {ears:{mode:'manual',value:.4},face:{mode:'auto'}},
    {face:{mode:'auto'}}, {ears:{mode:'auto'}}, {face:{mode:'auto',value:0}},
    {face:{mode:'manual',value:.4},ears:{mode:'manual'}}, undefined, {}]) {
    assert.throws(()=>dispatchPerformanceEvent({expression:'shy',posture:'think',gesture:'wink',blush},h)); assert.deepEqual(calls,[]);
  }
  assert.throws(()=>dispatchPerformanceEvent({expression:'shy',blush:{face:{mode:'manual',value:0}}},{setExpression:h.setExpression}), /setBlush/);
  assert.deepEqual(calls,[]);
  assert.throws(()=>parsePerformanceEvent('{"expression":"shy","blush":{"face":{"mode":"manual","value":0.4},"ears":{"mode":"auto"}}}'));
});
test('runtime preflight uses final action pair, preserves prayer storage and checks availability', () => {
  const policies=new ActionFaceController({supportedPostures:['idle','think','pray']});
  assert.equal(policies.setPolicy('think',{defaultExpression:'serious',allowedExpressions:['serious','doubt'],recommendedExpressions:['serious']}),true);
  const context={supportedExpressions:EXPRESSION_IDS,supportedPostures:['idle','think','pray'],posture:'think',canSelectExpression:(id,p)=>policies.canSelectExpression(id,p)};
  assert.throws(()=>validatePerformanceRequest(parsePerformanceEvent({expression:'shy'}),context));
  assert.doesNotThrow(()=>validatePerformanceRequest(parsePerformanceEvent({expression:'shy',posture:'idle'}),context));
  assert.doesNotThrow(()=>validatePerformanceRequest(parsePerformanceEvent({expression:'shy',posture:'pray'}),context));
  assert.throws(()=>validatePerformanceRequest(parsePerformanceEvent({posture:'worry'}),context));
  assert.throws(()=>validatePerformanceRequest(parsePerformanceEvent({expression:'happy'}),{...context,posture:'idle',supportedExpressions:['neutral']}));
  assert.throws(()=>validatePerformanceRequest(parsePerformanceEvent({blush:{face:{mode:'manual',value:0}}}),{...context,blushAvailable:false}), /独立泛红/);
});
test('preflight rejection occurs before any event setter and accepts a legal cross-action pair', () => {
  const calls=[]; const context={supportedExpressions:['neutral','shy'],supportedPostures:['idle','think'],posture:'think',canSelectExpression:(id,p)=>p==='idle'||id==='neutral'};
  const h={setExpression:id=>calls.push(['expression',id]),setPosture:id=>calls.push(['posture',id]),setBlush:v=>calls.push(['blush',v]),validateEvent:e=>validatePerformanceRequest(e,context)};
  assert.throws(()=>dispatchPerformanceEvent({expression:'shy',blush:{ears:{mode:'manual',value:.8}}},h)); assert.deepEqual(calls,[]);
  dispatchPerformanceEvent({expression:'shy',posture:'idle',blush:{ears:{mode:'manual',value:.8}}},h);
  assert.deepEqual(calls.map(c=>c[0]),['expression','posture','blush']);
});

test('eye effects accept manual weights and legacy auto mode with atomic validation', () => {
  const calls = [];
  let read = false;
  const context = { supportedExpressions: ['neutral', 'gentle'], supportedPostures: ['idle'], posture: 'idle' };
  const handlers = {
    setExpression: value => calls.push(value),
    setEyeEffects: value => calls.push(value),
    validateEvent: event => validatePerformanceRequest(event, context),
  };
  const wet = { expression: 'gentle', eyeEffects: { tears: .7 } };
  assert.throws(() => dispatchPerformanceEvent(wet, handlers), /眼部特效/u);
  context.eyeEffectIds = ['tears'];
  for (const eyeEffects of [null, [], {}, { tears: '0.7' }, { tears: true }, { tears: NaN }, { tears: -1 },
    { tears: 1.1 }, { tears: .5, unknown: 0 }, { get tears() { read = true; return 1; } }]) {
    assert.throws(() => dispatchPerformanceEvent({ ...wet, eyeEffects }, handlers));
  }
  assert.deepEqual(calls, []);
  assert.equal(read, false);
  const parsed = dispatchPerformanceEvent(wet, handlers);
  assert.notEqual(parsed.eyeEffects, wet.eyeEffects);
  assert.deepEqual(calls, ['gentle', { tears: 1 }]);
  assert.equal(parsed.eyeEffects.tears, 1);
  assert.equal(wet.eyeEffects.tears, .7);
  assert.deepEqual(parsePerformanceEvent('{"eyeEffects":{"tears":"auto"}}'), { eyeEffects: { tears: 'auto' } });
});
test('removed tear animation fields fail preflight before the legacy face setter runs', () => {
  const calls = [];
  const handlers = { setExpression: value => calls.push(value) };
  for (const tearMotion of ['off', 'drop', 'stream', 'stelle'])
    assert.throws(() => dispatchPerformanceEvent({ expression: 'gentle', tearMotion }, handlers), /只接受/);
  assert.deepEqual(calls, []);
});
test('first recovery frame retains the actual sleepy fallback clock, then releases smoothly', () => {
  const base = new ExpressionController(); const action = new ActionFaceController({ supportedPostures: ['idle', 'think'] });
  action.setPolicy('think', { defaultExpression: 'sleepy', allowedExpressions: ['sleepy'], recommendedExpressions: ['sleepy'] });
  const holding = { posture: 'think', activePosture: 'think', bodyStage: 'hold' };
  const idle = { posture: 'idle', activePosture: 'idle', bodyStage: 'idle' };
  action.update(.3, base.getState(), holding);
  const first = action.compose(base.getState(), idle);
  assert.equal(first.actionFaceConstrained, false);
  assert.equal(first.actionFaceOverrideActive, true);
  assert.equal(first.actionFaceBaseWeights.sleepy, 1);
  for (let i = 0; i < 15; i++) {
    const previous = action.compose(base.getState(), idle);
    base.setBlinkSleepyWeight(previous.actionFaceConstrained || previous.actionFaceOverrideActive ? previous.actionFaceBaseWeights.sleepy : null);
    const expected = 1 / (1 + 1.4 * previous.actionFaceBaseWeights.sleepy);
    assert.ok(Math.abs(base.getState().blinkTimeScale - expected) < 1e-10);
    const s = base.update(.02); action.update(.02, s, idle);
  }
  assert.equal(base.getState().blinkTimeScale, 1);
});

test('effective sleepy clock override preserves legacy defaults and returns to the requested clock', () => {
  const c=new ExpressionController(); c.setExpression('sleepy'); c.update(.3);
  assert.equal(c.getState().blinkTimeScale,1/2.4);
  c.setBlinkSleepyWeight(0); assert.equal(c.getState().blinkTimeScale,1);
  c.setBlinkSleepyWeight(.5); assert.equal(c.getState().blinkTimeScale,1/1.7);
  for(const value of [-1,2,NaN,Infinity,'0']) assert.equal(c.setBlinkSleepyWeight(value),false);
  c.setBlinkSleepyWeight(null); assert.equal(c.getState().blinkTimeScale,1/2.4);
});
