'use strict';
importScripts('vector-press.js', 'auction.js', 'emoji-press.js');
let tracker = null;

self.onmessage = ({data}) => {
  try {
    const {width, height, tones, population, seed, markOptions} = data;
    if (data.motion==='track' && tracker) {
      const placements=tracker.advance({width,height,rgba:data.rgba});
      self.postMessage({phase:'ready',tracked:true,placements});
      return;
    }
    const analysis = PlateVectorPress.analyze({width, height, tones}, population, seed, markOptions);
    self.postMessage({phase: 'auction'});
    const emoji = data.press === 'emoji';
    const emojiTeams = emoji && data.emojiTeams === true;
    const source = emoji ? {width,height,rgba:data.rgba} : null;
    const colors = emojiTeams ? PlateEmojiPress.teamColors(analysis,source,data.entries) : null;
    const result = PlateAuction.run(analysis.regions, population, seed, {
      ...markOptions,singleImpression:true,teamColorFit:colors?.fit
    });
    self.postMessage({phase: 'drawing'});
    const print=emoji
      ? {placements:PlateEmojiPress.render(analysis,result.moves,source,data.entries,{seed,markScale:data.markScale,emojiTeams,colors})}
      : {proof:PlateVectorPress.render(analysis,result.owners)};
    if (emoji && data.motion==='track' && result.moves.length) {
      importScripts('emoji-motion.js');
      tracker=PlateEmojiMotion.start(source,print.placements);
    }
    self.postMessage({phase: 'ready', ...print, moves: result.moves, summary: result.summary});
  } catch (error) {
    self.postMessage({phase: 'error', message: error.message || 'The print could not be prepared.'});
  }
};
