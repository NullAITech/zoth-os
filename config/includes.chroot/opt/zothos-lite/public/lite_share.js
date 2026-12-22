/**
 * ZothOS-Lite shareable view links (pure, no DOM).
 *
 * Encodes the Azoth mood + guide tab into a shareable query string
 * (?mood=&tab=) and parses it back with strict allowlists.
 * Prefill only — pure client-side view state, applied through real
 * control clicks.
 *
 * UMD: works as window.LiteShare in the browser and as a CommonJS module
 * under node for unit tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LiteShare = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MOODS = ['IDLE', 'THINKING', 'REASONING', 'ALERT', 'AMNESIC', 'TRANSMITTING'];
  var TABS = ['tabAmnesic', 'tabAI', 'tabPersistence', 'tabZothNet', 'tabModular'];

  function parseLiteView(search) {
    var p;
    try {
      p = new URLSearchParams(search || '');
    } catch (e) {
      return null;
    }
    var out = {};
    if (p.has('mood')) {
      var m = (p.get('mood') || '').toUpperCase();
      if (MOODS.indexOf(m) >= 0) out.mood = m;
    }
    if (p.has('tab')) {
      var t = p.get('tab');
      if (TABS.indexOf(t) >= 0) out.tab = t;
    }
    return Object.keys(out).length ? out : null;
  }

  function buildLiteQuery(o) {
    var p = new URLSearchParams();
    o = o || {};
    if (typeof o.mood === 'string' && MOODS.indexOf(o.mood.toUpperCase()) >= 0) {
      if (o.mood.toUpperCase() !== 'IDLE') p.set('mood', o.mood.toUpperCase());
    }
    if (TABS.indexOf(o.tab) >= 0 && o.tab !== 'tabAmnesic') p.set('tab', o.tab);
    return p.toString() ? '?' + p.toString() : '';
  }

  return {
    MOODS: MOODS,
    TABS: TABS,
    parseLiteView: parseLiteView,
    buildLiteQuery: buildLiteQuery
  };
}));
