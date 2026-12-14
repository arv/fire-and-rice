/**
 * The guide's one authored layer: the historical context behind each thing,
 * in the voice of a civilopedia: measured, encyclopedic, now and then dry.
 * Everything the game does with a thing (its costs, rates and rules) comes
 * from the defs and the tooltips' own sentences, so none of it is repeated
 * here, and no number from the game appears in this prose to go stale after
 * a balance change. Years are history, and may stay.
 *
 * Total records on purpose: add a building, unit or good to the game and
 * this file stops compiling until the guide can say what it is.
 */
import * as B from '../../sim/ids/buildingTypeIdEnum.ts';
import * as G from '../../sim/ids/goodIdEnum.ts';
import type {BuildingTypeId, GoodId, UnitTypeId} from '../../sim/ids/types';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';

export interface History {
  /** The Japanese word, in rōmaji, where the game's name is a translation. */
  term?: string;
  /** Paragraphs. */
  text: readonly string[];
}

export const BUILDING_HISTORY: Readonly<Record<BuildingTypeId, History>> = {
  [B.headquarters]: {
    term: 'yakata',
    text: [
      'Long before the soaring keeps that now stand for the age, a Japanese lord governed from his yakata: a residence on the plain, ringed by a moat and an earthen bank, with halls for audiences, storehouses for the harvest and quarters for his household and retainers. It was less a fortress than an office with a ditch around it, and it was where the real business of lordship was done: counting rice, hearing disputes and mustering men.',
      'Most warlords of the early Sengoku period never ruled from anything grander. When danger came they retreated to a fort in the hills behind, and when it passed they came back down to the plain, where the fields, the roads and the taxpayers were.',
    ],
  },
  [B.woodcutter]: {
    text: [
      'Japan is a land of mountains, and its mountains were a land of trees. Villages held customary rights to the wooded slopes above their fields, from which they drew timber, firewood, charcoal wood and the leaf litter that fed their paddies. These rights were jealously guarded and frequently fought over, sometimes more fiercely than the fields themselves.',
      'The Sengoku period was hard on the forests. Every castle, bridge, temple and siege tower began with an axe, and so did every charcoal kiln and smelting furnace. Lords who understood the value of timber began to close whole mountains to cutting, reserving the best cedar and cypress for their own projects, an early and not entirely voluntary experiment in forestry.',
    ],
  },
  [B.charcoalKiln]: {
    term: 'sumiyaki',
    text: [
      'Wood stacked in a pit or an earthen kiln and burned slowly with little air comes out as charcoal: lighter, cleaner and far hotter than the log it once was. The charcoal burners who worked the hills, often families who passed the craft down for generations, supplied the fuel without which no iron could be smelted and no blade forged.',
      'Nothing was wasted. The ash left in the kiln was carried down to the fields, where plant ash was one of the few fertilisers available to a medieval farmer. It is a pleasing symmetry that the same trees which armed a province also helped to feed it.',
    ],
  },
  [B.quarry]: {
    text: [
      'The great castles of the late sixteenth century stood on bases of stone: sloping walls of unmortared rock, curving upward like the flank of a hill. The masters of the craft were the Anōshū, stonemasons from Anō in Ōmi province, whose walls of rough, unshaped stones have outlasted nearly every timber keep that ever stood above them. Their methods were secret, their fees were high, and their work was worth it.',
      'Quarries in the volcanic regions yielded a second treasure. Sulfur, gathered around fumaroles and hot springs, was so plentiful that Japan exported it to Ming China in great quantities, where it went into Chinese gunpowder. In time, of course, the Japanese found a use for it themselves.',
    ],
  },
  [B.ricePaddy]: {
    term: 'ta',
    text: [
      'Rice was not merely the staple food of medieval Japan; it was the measure of all things. Wealth, taxes and military obligations were reckoned in koku of rice, a koku being roughly what one person eats in a year. A lord’s rank was his domain’s yield, and a samurai’s salary was a stipend of so many koku. When Toyotomi Hideyoshi ordered his great land survey in the 1580s and 1590s, it was the rice yield of every field in the realm that his officials measured and recorded.',
      'Wet-rice farming demanded enormous labour and close cooperation: terraces had to be levelled, dikes maintained and water shared between neighbours according to ancient and much-argued custom. The plant repaid the effort twice over. Its grain fed the people, and its straw became rope, sandals, rain capes, floor mats, thatch and fodder. A farmer who threw away straw was a farmer nobody had met.',
    ],
  },
  [B.fishery]: {
    text: [
      'In a country where Buddhist teaching discouraged the eating of meat, fish provided most of the protein in the common diet. Coastal villages worked the shallows with nets, weirs and lines, river communities trapped the seasonal runs of salmon and sweetfish, and the catch that could not be eaten fresh was dried, salted or fermented for the journey inland.',
      'Fishing rights were as carefully apportioned as rice land, and fishing villages often owed their lords a share of the catch in place of rice. Porters carried dried fish deep into the mountains, which is how a farmer in Shinano might come to taste the sea without ever having seen it.',
    ],
  },
  [B.market]: {
    term: 'ichi',
    text: [
      'Medieval Japanese markets were periodic affairs, held on fixed days of the month: three times in a sansai-ichi, six in a rokusai-ichi. They gathered at crossroads, river landings and temple gates, wherever people already came, and on market day a quiet field might fill with stalls selling rice, cloth, salt, iron, pottery and gossip.',
      'Business was done largely in copper coin imported from China, and controlled by merchant guilds, the za, which held monopolies on particular trades in return for dues paid to a temple, a shrine or a noble patron. Ambitious lords came to see these privileges as an obstacle to their own revenues, and the guilds’ long, comfortable arrangement was about to come under attack.',
    ],
  },
  [B.shrine]: {
    term: 'jinja',
    text: [
      'Every village in Japan had its shrine, dedicated to the local kami: the spirits of a mountain, a spring, an ancestor or the rice itself. The shrine was the heart of village life. Its festivals marked the planting and the harvest, and the association of households that tended it, the miyaza, was often the same body that shared out irrigation water and settled disputes.',
      'In the lawless decades of the Sengoku period, these village associations grew into self-governing communities that could negotiate with lords, refuse unjust taxes and, when pressed, take up arms. A village that prayed together, it turned out, could also argue together.',
    ],
  },
  [B.watchtower]: {
    term: 'yagura',
    text: [
      'The word yagura originally meant “arrow store”, and the earliest towers were exactly that: raised wooden platforms where archers kept their arrows and their watch. They stood at gates, fords, mountain passes and bends in the road, wherever an approaching enemy could be seen before he arrived.',
      'Signals of smoke, fire and drums passed warning from tower to tower faster than any messenger could ride. And a handful of archers behind a timber parapet could hold off a far larger force long enough for help to come, which, in the Sengoku period, it frequently did not.',
    ],
  },
  [B.fort]: {
    term: 'toride',
    text: [
      'For most of the Sengoku period, a fortification meant an earthwork on a hilltop. Builders cut ditches across the ridge, levelled terraces into baileys, raised palisades and gate towers, and relied on the steepness of the mountain to do the rest. Thousands of these yamashiro, or mountain castles, were built across Japan, and their overgrown remains still mark almost every summit of any strategic value.',
      'Holding a fort was what made a man master of the land around it. Taking one was the business of every campaign, and many changed hands so often that the local farmers stopped asking whose they were and simply waited to be told.',
    ],
  },
  [B.forester]: {
    text: [
      'A century of war and building stripped the hills around the capital and the great castle towns bare. Landslides and floods followed the axe, and timber had to be floated in from ever more distant provinces at ever greater expense.',
      'Some domains responded by planting. Cedar and cypress were set out in rows on cleared slopes, guarded by wardens and reserved for the lord’s use. It was slow work, measured in generations rather than seasons, and the men who planted the trees rarely lived to see them felled. Japan’s great tradition of managed forestry, which would flourish under the Tokugawa, has its roots here.',
    ],
  },
  [B.ironSandPit]: {
    term: 'satetsu',
    text: [
      'Japan is poor in iron ore but rich in iron sand, the heavy black grains of magnetite that weather out of granite. The richest deposits lay in the mountains of the Chūgoku region, where Izumo and its neighbours became the centre of Japanese iron making.',
      'The miners’ method was simple and destructive. They cut into weathered hillsides and let streams carry the earth down through channels and settling pools, where the light grit washed away and the heavy black sand remained. Whole hills were carried off this way, and the silt they left behind built new plains at the river mouths, a geological side effect nobody had planned.',
    ],
  },
  [B.tatara]: {
    term: 'tatara',
    text: [
      'The tatara was a low, rectangular clay furnace, built anew for every firing. For three days and nights a crew fed it with iron sand and charcoal while workers pumped great foot-operated bellows, and a master smelter, the murage, watched the colour of the flames and judged the work by eye. He did not sleep for the length of the firing; it was said he could tell the temperature of the furnace from the sound alone.',
      'When the smelt was done the furnace was broken apart to free the kera, a massive bloom of iron and slag. The finest part of it was tamahagane, the steel prized by swordsmiths. The rest was cruder pig iron, destined for tools, nails and the everyday ironmongery of a nation at war.',
    ],
  },
  [B.smithy]: {
    term: 'kaji',
    text: [
      'The village smith was among the most important people in any community, for he made and mended the tools that every other trade depended on: hoes, sickles, axes, saws, nails and hinges. A village without a smith soon became a village without much of anything else.',
      'In wartime the same forges turned to other work. Spearheads were cheap and quick to make, and the new mass-produced armours of the period called for plates by the thousand. Smiths who could work fast and in quantity found themselves much in demand, and some of their lords found themselves much in debt.',
    ],
  },
  [B.granary]: {
    term: 'kura',
    text: [
      'The kura was a storehouse with thick walls of clay and plaster over a timber frame, a small door and tiny windows. It was proof against rats, damp and above all fire, the great destroyer of Japanese towns, which could burn a district of wooden houses to the ground while the kura in their midst stood untouched.',
      'Rice stored in a kura was rice a lord could count on. A full granary meant a domain could last a siege or survive a bad harvest; an empty one meant it could do neither. Merchants built kura too, and in time the white walls of their storehouses became a symbol of wealth itself.',
    ],
  },
  [B.sakeBrewery]: {
    term: 'sakaya',
    text: [
      'Some of the finest sake of the medieval period was brewed in Buddhist temples, whose monks refined the techniques of polishing rice and managing fermentation. Temple sake, sōbōshu, was famous throughout the land, which may tell us something about how strictly certain monasteries kept their vows.',
      'In the cities, brewing became big business. The sake brewers of Kyoto grew so wealthy that they turned to moneylending, and for a time the sakaya were the capital’s bankers. Sake was poured to honour the kami, to seal agreements, to celebrate victories and to reward loyal retainers, and there was seldom a shortage of occasions for any of them.',
    ],
  },
  [B.stable]: {
    term: 'umaya',
    text: [
      'Japanese horses were small, hardy and sure-footed, better suited to mountain trails than to galloping across open plains. The finest were bred in the north and east, in Kai, Shinano and Mutsu, and a good horse from those regions was a gift fit for a lord.',
      'Stables were kept with great care, often with a monkey tethered inside, in the belief that it protected the horses from illness. Whatever the merits of the monkey, the horses certainly benefited from the straw of the paddies, which provided bedding and fodder in abundance.',
    ],
  },
  [B.scribeHouse]: {
    term: 'kenchi',
    text: [
      'A lord who wanted to tax his land first needed to know what it was. Surveyors measured each field, graded the quality of its soil, estimated its yield and recorded the name of the farmer who tilled it. The result, set down by scribes in great registers, turned a patchwork of customs and claims into a ledger.',
      'The most famous survey was ordered by Toyotomi Hideyoshi, who sent his officials into every province with standard measuring rods and standard rice measures. The taikō kenchi swept away centuries of overlapping rights and established a single, rigorous basis for taxation. It was efficient, thorough and deeply unpopular, which is roughly what one would expect.',
    ],
  },
  [B.temple]: {
    term: 'tera',
    text: [
      'The great Buddhist temples of medieval Japan were not only places of worship but powers in their own right, with vast estates, markets, toll stations and armies of warrior monks. The monks of Enryaku-ji on Mount Hiei were notorious for descending on Kyoto to press their demands, and the emperors themselves could do little about it.',
      'The followers of the Ikkō sect went further: their leagues overthrew the governor of Kaga province in 1488 and ruled it themselves for nearly a century. Oda Nobunaga, who did not care for rivals, burned Enryaku-ji in 1571 and spent a decade besieging the Ikkō fortress of Ishiyama Hongan-ji. A temple’s blessing was worth courting, but its hostility could cost a warlord years.',
    ],
  },
  [B.castle]: {
    term: 'shiro',
    text: [
      'In 1576 Oda Nobunaga began building Azuchi castle on the shores of Lake Biwa. It rose on a towering stone base, with layered baileys climbing the hill and, at the summit, a keep of seven storeys, lacquered and gilded and painted inside by the finest artists of the day. It was a fortress, a palace and a declaration in one, and it set the pattern for the castles that followed.',
      'These new castles were built not only to be defended but to be seen. They dominated the plains below and the towns that grew up around them, and they announced to every traveller who ruled the province. Azuchi itself stood for barely six years before it was burned in the turmoil after Nobunaga’s death, a reminder that in the Sengoku period even the grandest statements were provisional.',
    ],
  },
  [B.swordsmith]: {
    term: 'katanakaji',
    text: [
      'The forging of a Japanese sword was as much ritual as craft. The smith purified himself and his forge, then heated, hammered and folded tamahagane again and again, driving out impurities and building up layers of steel. The blade was coated in clay before quenching, thin at the edge and thick at the spine, which gave the sword its hard edge, its resilient back and its characteristic curve.',
      'Yet the Sengoku period was also an age of mass production. The schools of Bizen and Mino turned out blades by the tens of thousands, many of them for export to China. A master’s sword might be worth a fortune and be handed down for centuries; a common blade was a tool of war, made quickly and expected to break.',
    ],
  },
  [B.powderMill]: {
    text: [
      'Gunpowder is a mixture of charcoal, sulfur and saltpetre, ground together while damp and then dried and grained. Japan had abundant charcoal and sulfur, but saltpetre was another matter, and for years most of it arrived by ship through the ports of Kyūshū and Sakai.',
      'Necessity, as so often, proved inventive. In the remote mountain villages of Gokayama, farmers learned to make saltpetre from soil, grass and silkworm droppings fermented under the floors of their houses, and they supplied powder makers through the period. It was not pleasant work, but it was strategically invaluable, and it smelled accordingly.',
    ],
  },
  [B.harbour]: {
    term: 'minato',
    text: [
      'Sakai, Hirado and, from 1571, Nagasaki were the gateways of Sengoku Japan. Chinese junks brought silk, porcelain and copper coin, and from 1543 the Portuguese carracks known as the “black ships” brought European goods, Christian missionaries and, most consequentially of all, the matchlock musket.',
      'The merchants who controlled this trade grew enormously rich. Sakai was governed by a council of its own merchants, defended by its own moat and its own hired soldiers, and was compared by visiting Jesuits to Venice. Warlords who needed guns and gunpowder had to deal with such men, and the merchants knew it.',
    ],
  },
  [B.teaPlantation]: {
    term: 'chaen',
    text: [
      'Tea came to Japan with Buddhist monks returning from China, who drank it to stay awake through long hours of meditation. The plantations of Uji, south of Kyoto, came to grow the most celebrated tea in the country, and their leaf was sought after by emperors, shoguns and anyone who wished to be thought cultivated.',
      'The finest bushes were shaded under straw and reed screens for weeks before the spring picking, which made the young leaves tender, sweet and a deep green. These were steamed, dried and ground to the fine powder whisked into the bowls of the tea ceremony.',
    ],
  },
  [B.teaHouse]: {
    term: 'chashitsu',
    text: [
      'The tea master Sen no Rikyū refined the tea ceremony into an art of rustic simplicity, wabi, performed in a small, plain hut entered on one’s knees through a low door, so that lord and commoner alike had to bow to enter. Inside, every gesture, utensil and flower was considered, and nothing was there for show.',
      'The irony is that the warlords who patronised Rikyū used tea for very public purposes. Oda Nobunaga controlled who was permitted to hold a ceremony and rewarded loyal generals with famous tea bowls instead of land, and Toyotomi Hideyoshi held a tea gathering at Kitano in 1587 to which the whole country was invited. Rikyū himself was ordered by Hideyoshi to take his own life in 1591. The reasons remain obscure; the lesson about the politics of taste does not.',
    ],
  },
  [B.castleTown]: {
    term: 'jōkamachi',
    text: [
      'As lords built great castles on the plains, they ordered their retainers to leave their country estates and live beneath the castle walls, where they could be watched and called upon. Artisans and merchants followed the samurai, and the castle town became the commercial and administrative centre of the province.',
      'To draw trade to his towns, Oda Nobunaga proclaimed rakuichi rakuza, “free markets, free guilds”, abolishing the old guild monopolies and the tolls that went with them. Many of Japan’s great cities, among them Edo, Osaka and Nagoya, grew from castle towns, and some of their streets still follow the plans laid out by Sengoku lords.',
    ],
  },
};

export const UNIT_HISTORY: Readonly<Record<UnitTypeId, History>> = {
  [U.settler]: {
    term: 'hyakushō',
    text: [
      'The common people of medieval Japan owed their lord not only a share of their harvest but their labour. When the lord wished to build a castle, dig a moat or move an army, the villages were called upon to supply men, and those men hauled timber, carried stone, dug ditches and bore supplies on their backs over mountain roads.',
      'Almost everything built in the Sengoku period was carried to its site by human hands. History records the names of the lords who ordered the castles; it rarely records the names of the people who carried them up the hill.',
    ],
  },
  [U.worker]: {
    term: 'shokunin',
    text: [
      'A craftsman who has taken up a trade: a smith, a brewer, a miner, a monk. Skilled hands were scarce in a country forever at war, and lords competed to attract artisans to their domains with grants of land, tax exemptions and protection.',
      'The Japanese ideal of the shokunin, a craftsman who devotes a lifetime to perfecting a single skill, took shape in this period and has never quite gone away.',
    ],
  },
  [U.packHorse]: {
    term: 'bashaku',
    text: [
      'Where boats could not go, goods went by pack horse. The bashaku, the pack-horse drivers, led strings of horses along the mountain roads between markets, ports and castle towns, carrying rice, salt, timber and anything else that could be lashed to a saddle.',
      'The drivers were numerous, mobile and well organised, which made them dangerous. Their uprisings, the bashaku ikki, could close a province’s roads and bring trade to a halt, and more than one lord learned to treat them with a measure of respect.',
    ],
  },
  [U.boat]: {
    term: 'kaisen',
    text: [
      'In a country of mountains and coastline, the cheapest road was the sea. Coastal freighters carried rice, timber, salt and fish around the islands and along the Inland Sea, moving cargoes faster and more cheaply than any string of pack horses.',
      'Whoever controlled the straits controlled the trade, and the sea lords of the Inland Sea, the Murakami chief among them, grew rich by escorting ships through their waters, or by charging them for the privilege of not being attacked. The distinction was not always clear to the ships’ owners.',
    ],
  },
  [U.ashigaru]: {
    term: 'ashigaru',
    text: [
      'The ashigaru, literally “light feet”, were foot soldiers raised from the villages. At the start of the period they were little more than irregulars, notorious for looting. By its end they were drilled, uniformed troops who fought in close ranks and formed the great majority of every army in Japan.',
      'Their principal weapon was the long spear. In the armies of Oda Nobunaga these grew to over six metres in length, a hedge of steel points that no horseman could ride through and few cared to approach. The rise of the ashigaru marked the end of warfare as the private contest of mounted aristocrats, and the beginning of something far larger and far more organised.',
    ],
  },
  [U.musketeer]: {
    term: 'teppō ashigaru',
    text: [
      'In 1543 a Chinese junk carrying Portuguese traders was blown ashore on the island of Tanegashima. The local lord bought two of their matchlock guns, and ordered his smiths to copy them. Within a few decades Japanese gunsmiths were making them by the tens of thousands, and the gun was changing the face of Japanese war.',
      'At the battle of Nagashino in 1575, Oda Nobunaga and Tokugawa Ieyasu placed their gunners behind a wooden palisade and broke the charges of the famous Takeda cavalry. How exactly the guns were fired that day is still argued over by historians, but nobody disputes the result. A peasant with a gun could now kill the finest warrior in the land, and the warriors did not enjoy the news.',
    ],
  },
  [U.samurai]: {
    term: 'bushi',
    text: [
      'The samurai were the warrior class of Japan: mounted, armoured, trained from childhood in the arts of war and bound to their lord by ties of loyalty and service. In return for that service they received a stipend, reckoned in rice, which had to be paid in peace as in war.',
      'This made the samurai a lord’s most prized asset and his most expensive one. A household had to feed, house, horse and equip its warriors for life, whether there was a war that year or not. In the Sengoku period there usually was.',
    ],
  },
};

export const GOOD_HISTORY: Readonly<Record<GoodId, History>> = {
  [G.log]: {
    term: 'maruta',
    text: [
      'Japan built in wood. Cedar and cypress, straight-grained and resistant to rot, framed the halls, towers, bridges and temples of the age, and pine fed the kilns and hearths. Some temple beams were cut from trees already centuries old, and much of the fighting of the period ended with someone’s timber going up in flames.',
    ],
  },
  [G.stone]: {
    term: 'ishi',
    text: [
      'Stone came late to Japanese building. For most of the medieval period it was used for foundations, garden lanterns and little else, until the castle builders of the late sixteenth century discovered what massive stone bases could do for a fortress. Thereafter the demand for stone, and for the men who could stack it, was insatiable.',
    ],
  },
  [G.charcoal]: {
    term: 'sumi',
    text: [
      'Charcoal fuelled the furnaces of the smelters, the forges of the smiths and the braziers that warmed Japanese houses through the winter. It burns hot and clean, and a well-made piece rings like metal when struck.',
    ],
  },
  [G.ash]: {
    term: 'hai',
    text: [
      'Plant ash from hearths and kilns was carefully collected and spread on the fields. Rich in potash, it was one of the few fertilisers available before the age of manufactured ones, and ash dealers made a respectable living buying it from households and selling it to farmers.',
    ],
  },
  [G.rice]: {
    term: 'kome',
    text: [
      'Rice was food, wages and tax at once. Samurai were paid in it, lords were ranked by it, and taxes were assessed in it. A good harvest meant a domain could feed its people, pay its warriors and make war on its neighbours; a bad one could undo a lord without a single battle being fought.',
    ],
  },
  [G.straw]: {
    term: 'wara',
    text: [
      'The rice plant gave Japan its staple food and, as a kind of bonus, one of its most useful materials. Straw was woven into rope, sandals, rain capes, hats, mats and sacks, thatched onto roofs and fed to horses. A great many objects of daily life were simply straw arranged in different shapes.',
    ],
  },
  [G.fish]: {
    term: 'sakana',
    text: [
      'Fish was the main source of protein in the Japanese diet, eaten fresh by the coast and dried, salted or fermented inland. Many of the preserving techniques developed in this period survive in Japanese cooking today, though it is fair to say that not all of them have kept their popularity.',
    ],
  },
  [G.ironSand]: {
    term: 'satetsu',
    text: [
      'The heavy black grit of magnetite, washed out of weathered granite, was the main source of Japanese iron. It looks like nothing much, and it made swords that the world still admires.',
    ],
  },
  [G.sulfur]: {
    term: 'iō',
    text: [
      'Gathered at volcanic vents and hot springs, sulfur was so plentiful in Japan that it was one of the country’s leading exports to China. It is an essential ingredient of gunpowder, which in time gave the Japanese good reason to keep some for themselves.',
    ],
  },
  [G.pigIron]: {
    term: 'zuku',
    text: [
      'Pig iron, high in carbon, hard and brittle, was the humbler product of the tatara. It could not make a sword, but it could be cast into pots and worked into the tools, nails and fittings that the country used in vast quantities.',
    ],
  },
  [G.steel]: {
    term: 'tamahagane',
    text: [
      '“Jewel steel”: the finest metal broken from the heart of a tatara bloom and sorted by the smelter’s eye according to its carbon content. It was precious, limited and reserved above all for swords. A smith might reject much of what he was given, and no one argued with him.',
    ],
  },
  [G.axe]: {
    term: 'ono',
    text: [
      'The axe was the woodsman’s indispensable tool and, in a country built of timber, one of the most important objects a village could own. It was also a respectable weapon in a pinch, which the period provided plenty of.',
    ],
  },
  [G.shovel]: {
    term: 'suki',
    text: [
      'For digging iron sand, cutting irrigation ditches, raising earthworks and setting out saplings. The shovel did more to shape the Japanese landscape than any army, though it received considerably less credit.',
    ],
  },
  [G.pick]: {
    term: 'tsuruhashi',
    text: [
      'The tsuruhashi, the “crane’s bill”, was a double-pointed pick used to break stone and prise rock from the hillside. Quarrymen, miners and castle builders all depended on it.',
    ],
  },
  [G.sickle]: {
    term: 'kama',
    text: [
      'The sickle cut the rice at harvest and the tea in spring. It also armed many a peasant uprising, for when farmers took up weapons they generally took up the ones they already had.',
    ],
  },
  [G.net]: {
    term: 'ami',
    text: [
      'Nets of hemp and straw were cast from boats, dragged through the shallows and staked across river mouths. Mending them occupied the long evenings of fishing villages for centuries.',
    ],
  },
  [G.hammer]: {
    term: 'kanazuchi',
    text: [
      'The hammer was the tool of the carpenter, the builder and the smith alike. No hall was raised and no blade was folded without one, and a smith’s hammers were among his most personal possessions.',
    ],
  },
  [G.spear]: {
    term: 'yari',
    text: [
      'Cheap to make, easy to train with and deadly in disciplined ranks, the spear displaced the bow and the sword as the principal weapon of the Sengoku battlefield. A samurai’s reputation might rest on his sword, but most of the period’s battles were decided by spears.',
    ],
  },
  [G.armour]: {
    term: 'tōsei gusoku',
    text: [
      '“Modern equipment”: the armour of the Sengoku period, made of solid iron plates rather than the countless small scales laced together in earlier centuries. It was plainer, stronger, quicker to make and better at stopping a musket ball, and it was produced in quantities that would have astonished earlier generations of armourers.',
    ],
  },
  [G.matchlock]: {
    term: 'tanegashima',
    text: [
      'Named after the island where the Portuguese first came ashore with one. Japanese smiths copied the design within a year, improved it within a generation, and produced it in such numbers that within a few decades of its arrival the matchlock had transformed the way Japan made war.',
    ],
  },
  [G.sword]: {
    term: 'katana',
    text: [
      'The curved sword worn edge-up through the sash, the soul of the samurai, or so it was later said. In the Sengoku period a sword by a famous smith was valued as highly as land, and lords bestowed them as rewards on retainers they especially wished to honour.',
    ],
  },
  [G.horse]: {
    term: 'uma',
    text: [
      'Japanese horses were small by European standards, tough and sure-footed. A warhorse was the most costly part of a samurai’s equipment, and losing one was a serious blow to a warrior’s fortunes, as well as to his dignity.',
    ],
  },
  [G.sake]: {
    term: 'sake',
    text: [
      'Rice wine, offered to the kami, drunk to seal agreements and poured at every celebration. A lord who wished to honour a retainer or mark a victory reached for the sake, and it was considered poor form to refuse it.',
    ],
  },
  [G.saltpetre]: {
    term: 'enshō',
    text: [
      'The one ingredient of gunpowder that Japan could not easily produce at home. For years it came by sea from the south, at a price the merchants set, until the villages of Gokayama learned to make it themselves from fermented soil, a process best described from a distance.',
    ],
  },
  [G.gunpowder]: {
    term: 'kayaku',
    text: [
      'A mixture of saltpetre, sulfur and charcoal, ground fine and kept dry. Keeping it dry was the hard part: damp powder would not fire, and a heavy rain could silence a line of musketeers as surely as an enemy charge.',
    ],
  },
  [G.tea]: {
    term: 'cha',
    text: [
      'Powdered green tea, whisked into hot water in a single bowl. What began as a monk’s aid to meditation became, in the hands of the warlords, an instrument of politics, diplomacy and display. Never has a drink carried so much meaning in so few sips.',
    ],
  },
  [G.coin]: {
    term: 'zeni',
    text: [
      'Japan minted almost no coins of its own in this period, and relied instead on copper coins imported from China, strung on cords through their square holes. Worn, broken and counterfeit coins circulated alongside good ones, and merchants grew so particular about which they would accept that lords had to issue laws ordering them to take the bad with the good.',
    ],
  },
};
