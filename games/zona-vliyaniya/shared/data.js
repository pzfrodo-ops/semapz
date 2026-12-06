/* Зона влияния — данные мира. Общие для сервера и браузера.
   Названия локаций и группировок собраны в одном месте: их можно переименовать, не трогая логику. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ZoneData = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Баланс и лимиты. Все числа, которые видит игрок, берутся отсюда.
  const RULES = {
    maxSeats: 4,
    minSeats: 2,
    roundsOptions: [4, 6, 8],
    roundsDefault: 6,
    start: { ammo: 16, med: 2, food: 5 },
    caps: { ammo: 30, med: 4, food: 8 },
    garrisonCap: 15,
    garrisonStep: 5,          // каждые 5 патронов гарнизона = +1 к обороне
    garrisonBonusMax: 2,
    logisticsStep: 5,         // патроны кладут и забирают порциями по 5
    homeGarrison: 5,
    homeValue: 500,
    homeDefense: 3,
    mainHit: 3,               // верный ответ в штурме = +3 натиска
    supportCost: 4,           // патронов за один вопрос огневой поддержки
    supportMax: 2,            // не больше двух за штурм
    supportHit: 1,
    woundPenalty: 1,
    maxWounds: 2,
    attrition: 5,             // гарнизон теряет 5 патронов после штурма с верным ответом
    restFood: 2,
    sortieFood: 1,
    longRouteFood: 2,
    initiativeAmmo: 3,
    initiativeFood: 1,
    defendBonus: 100,
    streakBonus: 100,
    sackBonus: 300,
    heartBonus: 300,          // первый захват ЧАЭС
    emissionBonus: 50,
    emissionEvery: 3,
    stockCap: 6,
    npcRegen: 2,
    contestedFlip: 0.3,
    timers: { normal: 60, hard: 90, numeric: 60, decision: 60, support: 45 },
    pauses: { reveal: 5000, result: 4200, event: 3600, warn: 3200 },
    eventChance: [0.25, 0.3, 0.45, 0.6], // по уровню опасности 0..3
    longRouteEventBonus: 0.1,
    mercAmmo: 2,              // «Наёмники»: патроны за каждый захват
    tradeGive: 3,             // барахолка: отдать 3 единицы одного припаса…
    tradeGet: 2               // …и получить 2 другого
  };

  const RES = {
    ammo: { name: 'Патроны', short: 'патр.', one: 'патрон' },
    med: { name: 'Аптечки', short: 'апт.', one: 'аптечка' },
    food: { name: 'Провизия', short: 'пров.', one: 'паёк' }
  };

  const FACTIONS = [
    { id: 'loners', name: 'Одиночки', short: 'Одиночки', color: '#d2c6a4', dark: '#6b6142', home: 'cordon',
      perk: 'Тропы', perkText: 'Любой маршрут стоит 1 паёк, а шанс события на 10% ниже.',
      lore: 'Вольные ходоки с Кордона. Без устава, зато знают каждую тропу.' },
    { id: 'bandits', name: 'Бандиты', short: 'Бандиты', color: '#b07a4f', dark: '#5a3a22', home: 'valley',
      perk: 'Гоп-стоп', perkText: 'При захвате забирают весь гарнизон и все запасы точки.',
      lore: 'Хозяева Тёмной долины. Берут всё, что плохо лежит.' },
    { id: 'duty', name: '«Долг»', short: 'Долг', color: '#d0504a', dark: '#6e1f1b', home: 'bar',
      perk: 'Дисциплина', perkText: '+1 к обороне своих точек, где в гарнизоне от 5 патронов.',
      lore: 'Военизированный орден. Держит Бар и считает Зону заразой.' },
    { id: 'freedom', name: '«Свобода»', short: 'Свобода', color: '#62ad5e', dark: '#24521f', home: 'warehouses',
      perk: 'Лёгкая рука', perkText: 'Огневая поддержка стоит 3 патрона вместо 4.',
      lore: 'Анархисты с Армейских складов. Считают, что Зона принадлежит всем.' },
    { id: 'military', name: 'Военные', short: 'Военные', color: '#8f9b5b', dark: '#3d4521', home: 'agro',
      perk: 'Устав', perkText: 'Гарнизон даёт +1 к обороне за каждые 4 патрона; носят до 40 патронов.',
      lore: 'Блокпосты и НИИ Агропром. Приказ — не пускать никого.' },
    { id: 'scientists', name: 'Учёные', short: 'Учёные', color: '#e0a23e', dark: '#6b4609', home: 'yantar',
      perk: 'Методика', perkText: 'Ошибка в замерах на 20% меньше, +1 натиск в лабораториях, +1 аптечка за раунд, привал лечит на любой своей точке.',
      lore: 'Бункер на Янтаре. Меряют всё, что светится.' },
    { id: 'mercs', name: 'Наёмники', short: 'Наёмники', color: '#4fa3bb', dark: '#174a58', home: 'wild',
      perk: 'Контракт', perkText: 'Каждый захват приносит 2 патрона: контракт оплачен.',
      lore: 'Работают на тех, кто платит. Дикая территория — их контора.' },
    { id: 'monolith', name: '«Монолит»', short: 'Монолит', color: '#a98bdc', dark: '#46307a', home: 'pripyat',
      perk: 'Воля Камня', perkText: 'Выброс им не вредит, верный ответ в выброс даёт +150; пси-события проходят без вопроса.',
      lore: 'Фанатики из Припяти. Стерегут путь к центру Зоны.' }
  ];

  // Карта: 1600 × 1200 условных единиц, север сверху. География — по мотивам Зоны: Кордон на юге, ЧАЭС на севере.
  const MAP = { w: 1600, h: 1200 };

  // Типы мест: что даёт точка, кроме очков и дохода.
  const KINDS = {
    base: { name: 'База группировки', text: 'Стартовая точка группировки. Захватить нельзя, удачный штурм грабит треть припасов хозяина.' },
    site: { name: 'Локация', text: 'Обычная точка: очки, доход и место для гарнизона.' },
    lab: { name: 'Лаборатория', text: 'Ценная и опасная. В первый захват — артефакт. Учёным +1 натиск при штурме.' },
    heart: { name: 'ЧАЭС', text: 'Центр Зоны. Самая крепкая оборона, +300 очков за первый захват.' },
    camp: { name: 'Костёр', text: 'Привал у костра лечит ранение, чья бы ни была точка.' },
    checkpoint: { name: 'КПП', text: 'Свой КПП охраняет дорогу: вылазка с него проходит без событий. Приносит патроны.' },
    market: { name: 'Барахолка', text: 'Пока отряд стоит здесь, раз за ход можно обменять 3 единицы одного припаса на 2 другого. Ход не тратится.' },
    depot: { name: 'Депо', text: 'Склад на путях: +2 патрона за раунд хозяину.' },
    anomaly: { name: 'Аномальное поле', text: 'После каждого выброса здесь вырастает артефакт. Очень опасно.' }
  };

  const POINTS = [
    { id: 'cordon', kind: 'site', name: 'Кордон', sub: 'Деревня новичков', x: 760, y: 1105, npc: 'loners', def: 1, value: 200, danger: 1, shelter: true,
      prod: { food: 1 }, stock: { ammo: 2, food: 1 }, cats: ['Выживание', 'Природа', 'Зона'] },
    { id: 'checkpoint', kind: 'checkpoint', name: 'Блокпост', sub: 'Мост на Кордоне', x: 1010, y: 1115, npc: 'military', def: 2, value: 300, danger: 1, shelter: true,
      prod: { ammo: 2 }, stock: { ammo: 4 }, cats: ['Техника', 'История', 'Выживание'] },
    { id: 'camp_bridge', kind: 'camp', name: 'Костёр у насыпи', sub: 'Ж/д мост', x: 590, y: 1060, npc: 'loners', def: 1, value: 150, danger: 1, shelter: true, lp: 'l',
      prod: { food: 1 }, stock: { food: 2 }, cats: ['Выживание', 'Книги и кино', 'Зона'] },
    { id: 'marsh', kind: 'site', name: 'Болота', sub: 'Хутор в камышах', x: 135, y: 1060, npc: 'loners', contested: 'bandits', def: 1, value: 200, danger: 2, shelter: true,
      prod: { food: 1 }, stock: { food: 2, med: 1 }, cats: ['Природа', 'Мутанты', 'География'] },
    { id: 'market', kind: 'market', name: 'Барахолка', sub: 'Рынок на путях', x: 640, y: 935, npc: 'loners', def: 2, value: 200, danger: 1, shelter: true, lp: 'l',
      prod: { food: 1 }, stock: { food: 2, ammo: 2 }, cats: ['Техника', 'Человек', 'Группировки'] },
    { id: 'dump', kind: 'site', name: 'Свалка', sub: 'Кладбище техники', x: 835, y: 975, npc: 'bandits', contested: 'loners', def: 2, value: 200, danger: 2, shelter: false,
      prod: { ammo: 1 }, stock: { ammo: 3, med: 1 }, cats: ['Техника', 'Химия', 'Зона'] },
    { id: 'depot', kind: 'depot', name: 'Депо', sub: 'Сортировочная', x: 1085, y: 960, npc: 'bandits', contested: 'loners', def: 2, value: 300, danger: 2, shelter: true,
      prod: { ammo: 2 }, stock: { ammo: 4 }, cats: ['Техника', 'История', 'География'] },
    { id: 'agro', kind: 'site', name: 'Агропром', sub: 'НИИ', x: 400, y: 880, npc: 'military', contested: 'loners', def: 2, value: 300, danger: 2, shelter: true,
      prod: { med: 1 }, stock: { med: 1, ammo: 2 }, cats: ['Природа', 'Человек', 'Наука', 'Мутанты'] },
    { id: 'agro_under', kind: 'lab', name: 'Подземелья Агропрома', sub: 'Коллекторы', x: 250, y: 985, npc: null, def: 2, value: 300, danger: 3, shelter: true, lab: true,
      prod: {}, stock: { ammo: 6, med: 2 }, cats: ['Мутанты', 'Выживание', 'Зона'] },
    { id: 'deadcity', kind: 'site', name: 'Мёртвый город', sub: 'Брошенный райцентр', x: 320, y: 745, npc: 'bandits', contested: 'mercs', def: 2, value: 250, danger: 2, shelter: true, lp: 'l',
      prod: { ammo: 1 }, stock: { ammo: 2, food: 1 }, cats: ['История', 'География', 'Человек'] },
    { id: 'valley', kind: 'site', name: 'Тёмная долина', sub: 'База бандитов', x: 1225, y: 810, npc: 'bandits', def: 2, value: 300, danger: 2, shelter: true,
      prod: { ammo: 1 }, stock: { ammo: 3, food: 1 }, cats: ['Группировки', 'История', 'Мутанты'] },
    { id: 'x18', kind: 'lab', name: 'Лаборатория X-18', sub: 'Тёмная долина', x: 1390, y: 600, npc: null, def: 2, value: 400, danger: 3, shelter: true, lab: true,
      prod: {}, stock: { med: 2 }, cats: ['Наука', 'Физика Зоны', 'Мутанты'] },
    { id: 'duty_cp', kind: 'checkpoint', name: 'КПП «Долга»', sub: 'Застава у Бара', x: 890, y: 850, npc: 'duty', def: 2, value: 250, danger: 1, shelter: true,
      prod: { ammo: 1 }, stock: { ammo: 3 }, cats: ['Группировки', 'Техника', 'История'] },
    { id: 'bar', kind: 'site', name: 'Бар', sub: '«100 рентген»', x: 905, y: 730, npc: 'duty', def: 3, value: 400, danger: 1, shelter: true,
      prod: { food: 2 }, stock: { food: 3 }, cats: ['Группировки', 'Книги и кино', 'История'] },
    { id: 'wild', kind: 'site', name: 'Дикая территория', sub: 'Ж/д депо и цеха', x: 500, y: 715, npc: 'mercs', contested: 'duty', def: 2, value: 300, danger: 3, shelter: false,
      prod: { ammo: 1 }, stock: { ammo: 3 }, cats: ['Мутанты', 'География', 'Выживание'] },
    { id: 'freedom_cp', kind: 'checkpoint', name: 'КПП «Свободы»', sub: 'Ворота складов', x: 700, y: 665, npc: 'freedom', def: 2, value: 200, danger: 1, shelter: true,
      prod: { ammo: 1 }, stock: { ammo: 3 }, cats: ['Группировки', 'Техника', 'Книги и кино'] },
    { id: 'warehouses', kind: 'site', name: 'Армейские склады', sub: 'База «Свободы»', x: 735, y: 535, npc: 'freedom', contested: 'duty', def: 3, value: 400, danger: 2, shelter: true,
      prod: { ammo: 2 }, stock: { ammo: 4 }, cats: ['Техника', 'История', 'Группировки'] },
    { id: 'yantar', kind: 'site', name: 'Янтарь', sub: 'Бункер учёных', x: 290, y: 560, npc: 'scientists', def: 2, value: 300, danger: 2, shelter: true,
      prod: { med: 1 }, stock: { med: 2 }, cats: ['Наука', 'Физика Зоны', 'Человек'] },
    { id: 'x16', kind: 'lab', name: 'Лаборатория X-16', sub: 'Озеро Янтарь', x: 205, y: 330, npc: null, def: 2, value: 400, danger: 3, shelter: true, lab: true,
      prod: {}, stock: { med: 2, ammo: 2 }, cats: ['Физика Зоны', 'Наука', 'Аномалии и артефакты'] },
    { id: 'red_forest', kind: 'anomaly', name: 'Рыжий лес', sub: 'Мёртвые сосны', x: 440, y: 395, npc: null, def: 2, value: 250, danger: 3, shelter: false,
      prod: {}, stock: { med: 1 }, cats: ['Природа', 'Физика Зоны', 'Аномалии и артефакты'] },
    { id: 'radar', kind: 'site', name: 'Радар', sub: 'Антенные поля', x: 765, y: 330, npc: 'monolith', def: 3, value: 500, danger: 3, shelter: false,
      prod: {}, stock: { ammo: 3 }, cats: ['Техника', 'Космос', 'Физика Зоны'] },
    { id: 'limansk', kind: 'site', name: 'Лиманск', sub: 'Город на реке', x: 560, y: 195, npc: 'mercs', contested: 'monolith', def: 3, value: 400, danger: 3, shelter: true,
      prod: { food: 1 }, stock: { food: 2, ammo: 2 }, cats: ['География', 'История', 'Зона'] },
    { id: 'yanov', kind: 'camp', name: 'Станция Янов', sub: 'Вокзал', x: 965, y: 420, npc: 'loners', def: 1, value: 150, danger: 1, shelter: true,
      prod: { food: 1 }, stock: { food: 2, med: 1 }, cats: ['История', 'Техника', 'Выживание'] },
    { id: 'pripyat', kind: 'site', name: 'Припять', sub: 'Мёртвый город', x: 1040, y: 215, npc: 'monolith', def: 3, value: 500, danger: 3, shelter: true,
      prod: { food: 1 }, stock: { food: 2, ammo: 2 }, cats: ['Физика Зоны', 'История', 'Зона'] },
    { id: 'chnpp', kind: 'heart', name: 'ЧАЭС', sub: 'Саркофаг', x: 1330, y: 150, npc: 'monolith', def: 4, value: 800, danger: 3, shelter: true, heart: true,
      prod: {}, stock: { ammo: 6 }, cats: ['Физика Зоны', 'Зона', 'Пикник на обочине'] }
  ];

  /* Маршруты: [откуда, куда, 'long' — долгий (2 пайка, выше шанс события), промежуточные точки дороги, покрытие].
     Покрытие: road — асфальт, dirt — грунтовка, trail — тропа через лес и поля, rail — вдоль насыпи.
     Линия маршрута и дорога на подложке строятся по одним и тем же точкам. */
  const ROUTES = [
    ['cordon', 'checkpoint', '', [[880, 1140]], 'road'],
    ['cordon', 'camp_bridge', '', [[675, 1095]], 'dirt'],
    ['cordon', 'dump', '', [[795, 1040]], 'road'],
    ['camp_bridge', 'market', '', [[608, 995]], 'rail'],
    ['camp_bridge', 'agro', '', [[515, 1010], [450, 945]], 'dirt'],
    ['camp_bridge', 'marsh', 'long', [[430, 1115], [255, 1100]], 'trail'],
    ['marsh', 'agro_under', '', [[185, 1015]], 'dirt'],
    ['checkpoint', 'depot', '', [[1060, 1040]], 'road'],
    ['checkpoint', 'valley', 'long', [[1150, 1060], [1250, 930]], 'trail'],
    ['agro', 'agro_under', 'long', [[320, 955]], 'trail'],
    ['agro', 'market', '', [[525, 915]], 'road'],
    ['agro', 'deadcity', '', [[350, 815]], 'dirt'],
    ['deadcity', 'yantar', '', [[280, 650]], 'dirt'],
    ['deadcity', 'wild', '', [[415, 745]], 'road'],
    ['market', 'dump', '', [[735, 965]], 'road'],
    ['dump', 'depot', '', [[960, 995]], 'road'],
    ['dump', 'duty_cp', '', [[855, 910]], 'road'],
    ['depot', 'valley', '', [[1155, 890]], 'road'],
    ['dump', 'valley', 'long', [[960, 915], [1110, 865]], 'trail'],
    ['valley', 'x18', '', [[1310, 720], [1365, 660]], 'dirt'],
    ['duty_cp', 'bar', '', [[905, 790]], 'road'],
    ['bar', 'freedom_cp', '', [[800, 705]], 'road'],
    ['bar', 'warehouses', 'long', [[880, 620], [800, 560]], 'trail'],
    ['freedom_cp', 'wild', '', [[600, 700]], 'dirt'],
    ['freedom_cp', 'warehouses', '', [[715, 600]], 'road'],
    ['wild', 'yantar', 'long', [[395, 640]], 'rail'],
    ['yantar', 'x16', 'long', [[225, 450]], 'trail'],
    ['yantar', 'red_forest', 'long', [[375, 470]], 'trail'],
    ['warehouses', 'red_forest', 'long', [[600, 470], [520, 420]], 'trail'],
    ['warehouses', 'radar', '', [[770, 435]], 'road'],
    ['red_forest', 'limansk', '', [[475, 295]], 'dirt'],
    ['limansk', 'radar', 'long', [[650, 235], [720, 280]], 'trail'],
    ['radar', 'yanov', '', [[870, 385]], 'road'],
    ['radar', 'pripyat', 'long', [[860, 250], [960, 225]], 'road'],
    ['yanov', 'pripyat', '', [[1010, 320]], 'rail'],
    ['pripyat', 'chnpp', '', [[1180, 185]], 'road']
  ];

  // Артефакты: названия взяты из общего словаря Зоны, эффекты — наши.
  const ARTS = {
    empty: { name: 'Пустышка', when: 'Вопрос с вариантами', text: 'Убирает два неверных варианта.' },
    itch: { name: 'Зуда', when: 'Замер', text: 'Показывает узкий диапазон, где лежит ответ.' },
    bracelet: { name: 'Браслет', when: 'Свой ход', text: 'Снимает одно ранение и чинит снаряжение.' },
    spray: { name: 'Чёрные брызги', when: 'Штурм', text: '+1 натиск в текущем штурме.' }
  };

  const BOOSTS = {
    guide: { name: 'Проводник', text: 'Следующая вылазка без событий и бесплатно.' },
    adrenaline: { name: 'Кураж', text: '+1 натиск в ближайшем штурме.' },
    intel: { name: 'Разведданные', text: '−1 к обороне цели в ближайшем штурме.' }
  };

  /* События. where: условия по цели вылазки. Тексты пишутся с {loc} — названием цели.
     Эффекты: ['res',k,n] ['wound',n] ['heal',n] ['gear','broken'|'ok'] ['boost',id] ['art'] ['close',rounds]
              ['mod','activity',+1] ['garrison',n] ['score',n]
     Вариант с q — вопрос (2 обычный, 3 сложный). retreat — вылазка отменяется. */
  const EVENTS = [
    { id: 'dogs', kind: 'mutant', title: 'Стая слепых псов', w: 3, where: { minDanger: 1, outdoor: true },
      text: ['На подходе к точке «{loc}» из-за бетонных плит выкатывается стая слепых псов. След взят.',
             'Под насыпью у «{loc}» воют слепые псы. Обходить далеко, стрелять — шумно.'],
      opts: [
        { id: 'fire', label: 'Отстреляться', cost: { ammo: 4 }, hint: 'Проход без риска', ok: 'Стая рассеялась. Путь свободен.' },
        { id: 'sneak', label: 'Уйти по ветру', q: 2, hint: 'Верно — проход. Ошибка — ранение', ok: 'Псы потеряли запах.', fail: 'Псы догнали у оврага: ранение.', failEff: [['wound', 1]] },
        { id: 'back', label: 'Отступить', retreat: true, hint: 'Вылазка отменена, паёк потрачен', ok: 'Отряд вернулся на исходную.' }
      ], def: 'back' },
    { id: 'bloodsucker', kind: 'mutant', title: 'Кровосос в тумане', w: 2, where: { minDanger: 2, ids: ['agro', 'agro_under', 'valley', 'dump', 'x18', 'wild', 'marsh', 'deadcity', 'depot'] },
      text: ['Туман у точки «{loc}» дрогнул, и что-то невидимое тяжело задышало рядом.',
             'Возле «{loc}» в лужах появляются следы без хозяина. Кровосос охотится.'],
      opts: [
        { id: 'fire', label: 'Огонь на звук', cost: { ammo: 6 }, hint: 'Проход без риска', ok: 'Тварь отступила, оставив кровавый след.' },
        { id: 'still', label: 'Замереть и слушать', q: 3, hint: 'Верно — проход и Кураж (+1 натиск). Ошибка — ранение и поломка', ok: 'Вы угадали момент броска. Отряд на взводе: +1 натиск в штурме.', okEff: [['boost', 'adrenaline']], fail: 'Удар из пустоты: ранение, разбит прицел.', failEff: [['wound', 1], ['gear', 'broken']] },
        { id: 'back', label: 'Отступить', retreat: true, hint: 'Вылазка отменена', ok: 'Отряд ушёл тем же путём.' }
      ], def: 'back' },
    { id: 'controller', kind: 'psi', title: 'Пси-давление контролёра', w: 2, where: { ids: ['x16', 'x18', 'yantar', 'agro_under', 'radar', 'red_forest', 'limansk'] },
      text: ['Голова наливается свинцом: рядом с «{loc}» работает контролёр.',
             'Голоса в рации повторяют ваши мысли. Контролёр у «{loc}» нащупал отряд.'],
      opts: [
        { id: 'pills', label: 'Принять препараты', cost: { med: 1 }, hint: 'Проход без риска', ok: 'Препараты притупили давление. Идём дальше.' },
        { id: 'focus', label: 'Держать голову', q: 3, hint: 'Верно — проход. Ошибка — ранение', ok: 'Вы удержали контроль над собой.', fail: 'Сознание поплыло: ранение.', failEff: [['wound', 1]] },
        { id: 'back', label: 'Отступить', retreat: true, hint: 'Вылазка отменена', ok: 'Давление ослабло, как только отряд отошёл.' }
      ], def: 'back' },
    { id: 'snorks', kind: 'mutant', title: 'Снорки в коллекторе', w: 2, where: { ids: ['agro', 'agro_under', 'dump', 'valley', 'x18', 'marsh', 'depot'] },
      text: ['Из люков у «{loc}» с хрипом выпрыгивают снорки.',
             'Прыжки по крышам вагонов: снорки взяли «{loc}» в кольцо.'],
      opts: [
        { id: 'fire', label: 'Отстреляться', cost: { ammo: 3 }, hint: 'Проход без риска', ok: 'Снорки отступили в темноту.' },
        { id: 'run', label: 'Прорваться бегом', q: 2, hint: 'Верно — проход. Ошибка — минус 2 пайка', ok: 'Прорвались, не сбавляя шага.', fail: 'Пришлось бросить часть мешков: −2 пайка.', failEff: [['res', 'food', -2]] },
        { id: 'back', label: 'Отступить', retreat: true, hint: 'Вылазка отменена', ok: 'Отряд отошёл к своим.' }
      ], def: 'back' },
    { id: 'giant', kind: 'mutant', title: 'Псевдогигант', w: 1, where: { minDanger: 3, ids: ['radar', 'pripyat', 'x16', 'wild', 'chnpp', 'red_forest', 'limansk'] },
      text: ['Земля у «{loc}» вздрагивает. Псевдогигант идёт прямо на отряд.'],
      opts: [
        { id: 'fire', label: 'Огонь всем отрядом', cost: { ammo: 8 }, hint: 'Проход без риска', ok: 'Туша рухнула у самой дороги.' },
        { id: 'dodge', label: 'Увести за собой', q: 3, hint: 'Верно — проход. Ошибка — ранение и −2 пайка', ok: 'Вы увели тварь в аномалии.', fail: 'Ударная волна сбила с ног: ранение, рассыпаны пайки.', failEff: [['wound', 1], ['res', 'food', -2]] },
        { id: 'back', label: 'Отступить', retreat: true, hint: 'Вылазка отменена', ok: 'Отряд переждал в овраге и вернулся.' }
      ], def: 'back' },
    { id: 'zombies', kind: 'mutant', title: 'Зомбированные', w: 2, where: { ids: ['radar', 'pripyat', 'chnpp', 'x16', 'yantar', 'limansk', 'red_forest'] },
      text: ['У «{loc}» бредут зомбированные — бывшие ходоки, потерявшие разум.'],
      opts: [
        { id: 'fire', label: 'Отстреляться', cost: { ammo: 5 }, hint: 'Проход без риска', ok: 'Дорога чиста.' },
        { id: 'round', label: 'Обойти дворами', q: 2, hint: 'Верно — проход. Ошибка — ранение', ok: 'Обошли без единого выстрела.', fail: 'Очередь из окна: ранение.', failEff: [['wound', 1]] },
        { id: 'back', label: 'Отступить', retreat: true, hint: 'Вылазка отменена', ok: 'Отряд отошёл.' }
      ], def: 'back' },
    { id: 'anomaly', kind: 'anomaly', title: 'Аномалия на дороге', w: 3, where: { minDanger: 1 },
      text: ['Над дорогой к «{loc}» дрожит воздух: впереди «Жарка». Обход займёт время.',
             'Болт, брошенный перед отрядом, ушёл вверх и не упал. Путь к «{loc}» перекрыт «Трамплином».'],
      opts: [
        { id: 'bolts', label: 'Провешить болтами', q: 2, hint: 'Верно — проход. Ошибка — ранение', ok: 'Нашли безопасный коридор.', fail: 'Задело краем аномалии: ранение.', failEff: [['wound', 1]] },
        { id: 'detour', label: 'Обойти', cost: { food: 1 }, hint: 'Проход за 1 паёк', ok: 'Лишний крюк, но все целы.' },
        { id: 'through', label: 'Напролом', hint: 'Проход, но ранение', ok: 'Проскочили, но не все целыми.', eff: [['wound', 1]] }
      ], def: 'through' },
    { id: 'artifact', kind: 'loot', title: 'Артефакт в аномалии', w: 2, where: { minDanger: 2 },
      text: ['В аномальном поле у «{loc}» что-то светится. Похоже на артефакт.',
             'После выброса у «{loc}» выросло новое поле. В нём — находка.'],
      opts: [
        { id: 'take', label: 'Достать', q: 3, hint: 'Верно — артефакт. Ошибка — ранение', ok: 'Артефакт в контейнере.', okEff: [['art']], fail: 'Аномалия огрызнулась: ранение.', failEff: [['wound', 1]] },
        { id: 'skip', label: 'Не рисковать', hint: 'Без последствий', ok: 'Отряд прошёл мимо.' }
      ], def: 'skip' },
    { id: 'stash', kind: 'loot', title: 'Тайник ходока', w: 3, where: {},
      text: ['Под ржавой ванной у дороги к «{loc}» — чужой тайник. Унести можно одно.',
             'Отряд нашёл схрон погибшего ходока на подходе к «{loc}». Места в рюкзаках мало.'],
      opts: [
        { id: 'ammo', label: 'Взять патроны', hint: '+6 патронов', ok: 'Патроны в рюкзаках.', eff: [['res', 'ammo', 6]] },
        { id: 'med', label: 'Взять аптечки', hint: '+2 аптечки', ok: 'Аптечки в рюкзаках.', eff: [['res', 'med', 2]] },
        { id: 'food', label: 'Взять провизию', hint: '+3 пайка', ok: 'Провизия в рюкзаках.', eff: [['res', 'food', 3]] }
      ], def: 'ammo' },
    { id: 'guide', kind: 'buff', title: 'Попутчик-проводник', w: 2, where: {},
      text: ['У костра на пути к «{loc}» сидит старый ходок. Предлагает показать тропы.'],
      opts: [
        { id: 'pay', label: 'Заплатить проводнику', cost: { food: 1 }, hint: 'Следующая вылазка без событий и бесплатно', ok: 'Проводник поведёт отряд в следующий раз.', eff: [['boost', 'guide']] },
        { id: 'intel', label: 'Расспросить о цели', hint: '−1 к обороне цели в этом штурме', ok: 'Ходок рассказал, где у них слабое место.', eff: [['boost', 'intel']] }
      ], def: 'intel' },
    { id: 'jam', kind: 'bad', title: 'Заклинило оружие', w: 2, where: {},
      text: ['На подходе к «{loc}» у пулемётчика клинит затвор. Песок и ржавчина.'],
      opts: [
        { id: 'fix', label: 'Чинить на месте', q: 2, hint: 'Верно — без последствий. Ошибка — снаряжение сломано', ok: 'Затвор разобран и собран.', fail: 'Не вышло: снаряжение сломано (поддержка вдвое дороже до привала).', failEff: [['gear', 'broken']] },
        { id: 'go', label: 'Идти как есть', hint: 'Снаряжение сломано до привала', ok: 'Идём так. Огневая поддержка вдвое дороже до привала.', eff: [['gear', 'broken']] }
      ], def: 'go' },
    { id: 'wire', kind: 'bad', title: 'Растяжка', w: 2, where: { ids: ['checkpoint', 'wild', 'dump', 'warehouses', 'agro', 'valley', 'deadcity', 'duty_cp', 'freedom_cp'] },
      text: ['Под ногами у «{loc}» звякнула проволока. Взрыв.'],
      opts: [
        { id: 'bandage', label: 'Перевязать', cost: { med: 1 }, hint: 'Ранения нет', ok: 'Осколки достали, кровь остановили.' },
        { id: 'endure', label: 'Терпеть', hint: 'Ранение', ok: 'Идёте дальше, стиснув зубы.', eff: [['wound', 1]] }
      ], def: 'endure' },
    { id: 'patrol', kind: 'route', title: 'Патруль перекрыл дорогу', w: 2, where: { ids: ['checkpoint', 'agro', 'cordon', 'radar', 'warehouses', 'dump', 'duty_cp', 'freedom_cp', 'market', 'yanov'] },
      text: ['На дороге к «{loc}» встал патруль. Маршрут закроют на два раунда.'],
      opts: [
        { id: 'break', label: 'Пробиться', cost: { ammo: 5 }, hint: 'Проход, маршрут остаётся открытым', ok: 'Патруль отошёл, дорога открыта.' },
        { id: 'back', label: 'Отступить', retreat: true, hint: 'Вылазка отменена, маршрут закрыт на 2 раунда', ok: 'Отряд вернулся. Маршрут перекрыт.', eff: [['close', 2]] }
      ], def: 'back' },
    { id: 'activity', kind: 'route', title: 'Аномальная активность', w: 2, where: { minDanger: 2 },
      text: ['Счётчик трещит не переставая: у «{loc}» проснулись аномалии. Штурмовать будет труднее.'],
      opts: [
        { id: 'wait', label: 'Переждать', cost: { food: 1 }, hint: 'Активность спадёт', ok: 'Переждали — фон упал.' },
        { id: 'go', label: 'Штурмовать как есть', hint: '+1 к обороне цели в этом штурме', ok: 'Идёте в самое пекло.', eff: [['mod', 'activity', 1]] }
      ], def: 'go' },
    { id: 'skirmish', kind: 'route', title: 'Перестрелка у точки', w: 2, where: { npcHeld: true },
      text: ['У «{loc}» гремит чужой бой: гарнизон отбивается от мутантов.'],
      opts: [
        { id: 'use', label: 'Воспользоваться', hint: 'Гарнизон цели −5 патронов', ok: 'Гарнизон потрепан и растратил патроны.', eff: [['garrison', -5]] },
        { id: 'help', label: 'Помочь гарнизону', cost: { ammo: 3 }, hint: '+150 очков, гарнизон цели −5', ok: 'Вы прикрыли гарнизон. Слух о вас разошёлся по Зоне.', eff: [['garrison', -5], ['score', 150]] }
      ], def: 'use' },
    { id: 'military_stash', kind: 'loot', title: 'Ящик военных', w: 2, where: { ids: ['checkpoint', 'agro', 'warehouses', 'radar', 'duty_cp', 'freedom_cp', 'depot'] },
      text: ['Под маскировочной сетью у «{loc}» — забытый ящик с армейским имуществом.'],
      opts: [
        { id: 'ammo', label: 'Забрать патроны', hint: '+5 патронов', ok: 'Ящик опустел.', eff: [['res', 'ammo', 5]] },
        { id: 'med', label: 'Забрать аптечку', hint: '+1 аптечка и починка снаряжения', ok: 'Аптечка и ремкомплект ваши.', eff: [['res', 'med', 1], ['gear', 'ok']] }
      ], def: 'ammo' },
    { id: 'psi', kind: 'psi', title: 'Пси-излучение', w: 2, where: { ids: ['radar', 'yantar', 'x16', 'pripyat', 'chnpp', 'limansk', 'red_forest'] },
      text: ['Из-за «{loc}» бьёт пси-излучение. Без защиты отряд не дойдёт целым.'],
      opts: [
        { id: 'hold', label: 'Идти на волевых', q: 3, hint: 'Верно — проход. Ошибка — ранение', ok: 'Вы прошли сквозь гул.', fail: 'Кровь из носа, звон в ушах: ранение.', failEff: [['wound', 1]] },
        { id: 'pills', label: 'Препараты', cost: { med: 1 }, hint: 'Проход без риска', ok: 'Препараты сделали своё дело.' },
        { id: 'back', label: 'Отступить', retreat: true, hint: 'Вылазка отменена', ok: 'Отряд отошёл из зоны излучения.' }
      ], def: 'back' }
  ];

  const POINT = Object.fromEntries(POINTS.map(p => [p.id, p]));
  const FAC = Object.fromEntries(FACTIONS.map(f => [f.id, f]));
  const ADJ = Object.fromEntries(POINTS.map(p => [p.id, []]));
  for (const [a, b, kind] of ROUTES) { ADJ[a].push({ to: b, long: kind === 'long' }); ADJ[b].push({ to: a, long: kind === 'long' }); }
  for (const p of POINTS) if (!p.kind) p.kind = p.lab ? 'lab' : p.heart ? 'heart' : 'site';

  const BOT_NAMES = ['Сыч', 'Кедр', 'Барсук', 'Гвоздь', 'Пасечник', 'Лунь', 'Тихон', 'Морж', 'Кирза', 'Ёрш', 'Полкан', 'Сверчок', 'Лом', 'Филин', 'Чалый', 'Хмель'];
  const BOT_LEVELS = {
    easy: { name: 'Новички', acc: 0.52, yr: 40, rel: 0.4 },
    mid: { name: 'Опытные', acc: 0.68, yr: 20, rel: 0.22 },
    hard: { name: 'Ветераны', acc: 0.82, yr: 8, rel: 0.1 }
  };

  return { RULES, RES, FACTIONS, FAC, MAP, KINDS, POINTS, POINT, ROUTES, ADJ, ARTS, BOOSTS, EVENTS, BOT_NAMES, BOT_LEVELS };
});
