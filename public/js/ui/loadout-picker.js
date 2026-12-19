'use strict';

/**
 * 独立的比武地图 & 武学秘技展开选择页（支持单机与局域网房间共用）
 * - 主界面仅展示当前已选地图与已选秘技，大幅精简布局
 * - 点击卡片展开独立网格选择页，完全由 MAP_LIST/MAPS 与 SKILL_LIST/SKILLS 动态生成，为后续扩展任意数量地图与秘技留足空间
 */

const MAP_VISUAL_META = {
  bamboo: {
    accent: '#6ef5dd',
    banner: 'linear-gradient(135deg, #0b2429 0%, #174940 58%, #0d212c 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="44" cy="18" r="10" fill="#f8e6a8" opacity="0.9"/>
      <circle cx="48" cy="15" r="8.5" fill="#123835"/>
      <path d="M18 54V12M18 26L11 19M18 38L26 31" stroke="#6ef5dd" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M32 54V20M32 34L40 27" stroke="#45cfa8" stroke-width="2.8" stroke-linecap="round"/>
      <ellipse cx="32" cy="54" rx="22" ry="4" fill="#6ef5dd" opacity="0.28"/>
    </svg>`
  },
  huashan: {
    accent: '#9bd8ff',
    banner: 'linear-gradient(135deg, #132238 0%, #294668 58%, #18293f 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M6 52L24 18L36 37L44 25L58 52H6Z" fill="#6ca9db" opacity="0.55"/>
      <path d="M24 18L17 31L23 29L27 33L31 28L24 18Z" fill="#eef8ff"/>
      <path d="M44 25L39 34L44 32L49 35L44 25Z" fill="#eef8ff"/>
      <circle cx="15" cy="16" r="2.2" fill="#d8f0ff"/>
      <circle cx="51" cy="14" r="2.6" fill="#d8f0ff"/>
      <circle cx="35" cy="12" r="1.8" fill="#ffffff"/>
    </svg>`
  },
  lotus: {
    accent: '#6eeeff',
    banner: 'linear-gradient(135deg, #0a2335 0%, #135061 58%, #0e2a39 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M32 14C26 22 25 32 32 39C39 32 38 22 32 14Z" fill="#ff9cc2"/>
      <path d="M32 39C21 37 14 29 15 21C22 23 29 30 32 39Z" fill="#ff74aa" opacity="0.88"/>
      <path d="M32 39C43 37 50 29 49 21C42 23 35 30 32 39Z" fill="#ff74aa" opacity="0.88"/>
      <ellipse cx="32" cy="46" rx="20" ry="5" stroke="#6eeeff" stroke-width="2.2" opacity="0.85"/>
      <ellipse cx="32" cy="52" rx="13" ry="3" stroke="#6eeeff" stroke-width="1.6" opacity="0.55"/>
    </svg>`
  },
  imperial: {
    accent: '#ffd26b',
    banner: 'linear-gradient(135deg, #3c1216 0%, #6d2320 58%, #341612 100%)',
    svg: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M8 26C18 22 26 16 32 10C38 16 46 22 56 26L52 31H12L8 26Z" fill="#ffd26b"/>
      <rect x="16" y="31" width="6" height="19" fill="#d9423a"/>
      <rect x="42" y="31" width="6" height="19" fill="#d9423a"/>
      <rect x="26" y="35" width="12" height="15" rx="2" fill="#ffb84d" opacity="0.85"/>
      <rect x="10" y="50" width="44" height="5" rx="1.5" fill="#f5e6c4"/>
    </svg>`
  }
};

const FALLBACK_MAP_SVG = `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="32" cy="32" r="21" stroke="#6ef5dd" stroke-width="2.4" stroke-dasharray="6 4"/>
  <path d="M16 42L28 24L38 36L46 26L52 42H16Z" fill="#6ef5dd" opacity="0.72"/>
</svg>`;

const FALLBACK_SKILL_SVG = `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="32" cy="32" r="20" stroke="#c08cff" stroke-width="2.5"/>
  <path d="M32 14L37 27L50 32L37 37L32 50L27 37L14 32L27 27L32 14Z" fill="#e2c8ff"/>
</svg>`;

function getMapVisual(mapId, cfg) {
  const preset = MAP_VISUAL_META[mapId];
  if (preset) return preset;
  return {
    accent: (cfg && cfg.accent) || '#6ef5dd',
    banner: (cfg && cfg.banner) || 'linear-gradient(135deg, #112334 0%, #1e4254 58%, #0e1d2b 100%)',
    svg: (cfg && cfg.svg) || FALLBACK_MAP_SVG
  };
}

function getSkillSvg(skillId) {
  if (typeof SKILL_ICON_SVG !== 'undefined' && SKILL_ICON_SVG[skillId]) {
    return SKILL_ICON_SVG[skillId];
  }
  return FALLBACK_SKILL_SVG;
}

const loadoutPicker = {
  scope: 'solo',       // 'solo' | 'lan'
  openKind: null,      // null | 'map' | 'skill'
  mapFilter: 'all',    // 'all' | 'circle' | 'square'
  skillFilter: 'all',  // 'all' | 'cd' | 'limited'
  lanMapId: 'bamboo',
  lanSkillId: 'poison_dart',
  els: {},

  init() {
    this.els = {
      soloMapCard: document.getElementById('soloMapCard'),
      soloMapIcon: document.getElementById('soloMapIcon'),
      soloMapTag: document.getElementById('soloMapTag'),
      soloMapName: document.getElementById('soloMapName'),
      soloMapDesc: document.getElementById('soloMapDesc'),

      soloSkillCard: document.getElementById('soloSkillCard'),
      soloSkillIcon: document.getElementById('soloSkillIcon'),
      soloSkillTag: document.getElementById('soloSkillTag'),
      soloSkillName: document.getElementById('soloSkillName'),
      soloSkillDesc: document.getElementById('soloSkillDesc'),

      lanMapCard: document.getElementById('lanMapCard'),
      lanMapIcon: document.getElementById('lanMapIcon'),
      lanMapTag: document.getElementById('lanMapTag'),
      lanMapName: document.getElementById('lanMapName'),
      lanMapDesc: document.getElementById('lanMapDesc'),

      lanSkillCard: document.getElementById('lanSkillCard'),
      lanSkillIcon: document.getElementById('lanSkillIcon'),
      lanSkillTag: document.getElementById('lanSkillTag'),
      lanSkillName: document.getElementById('lanSkillName'),
      lanSkillDesc: document.getElementById('lanSkillDesc'),

      mapOverlay: document.getElementById('mapPickerOverlay'),
      mapSub: document.getElementById('mapPickerSub'),
      mapFilters: document.getElementById('mapPickerFilters'),
      mapCurrent: document.getElementById('mapPickerCurrent'),
      mapGrid: document.getElementById('mapPickerGrid'),
      btnCloseMap: document.getElementById('btnCloseMapPicker'),

      skillOverlay: document.getElementById('skillPickerOverlay'),
      skillSub: document.getElementById('skillPickerSub'),
      skillFilters: document.getElementById('skillPickerFilters'),
      skillCurrent: document.getElementById('skillPickerCurrent'),
      skillGrid: document.getElementById('skillPickerGrid'),
      btnCloseSkill: document.getElementById('btnCloseSkillPicker')
    };

    if (this.els.soloMapCard) {
      this.els.soloMapCard.addEventListener('click', () => this.openMapPicker('solo'));
    }
    if (this.els.soloSkillCard) {
      this.els.soloSkillCard.addEventListener('click', () => this.openSkillPicker('solo'));
    }
    if (this.els.lanMapCard) {
      this.els.lanMapCard.addEventListener('click', () => this.openMapPicker('lan'));
    }
    if (this.els.lanSkillCard) {
      this.els.lanSkillCard.addEventListener('click', () => this.openSkillPicker('lan'));
    }

    if (this.els.btnCloseMap) {
      this.els.btnCloseMap.addEventListener('click', () => this.close());
    }
    if (this.els.btnCloseSkill) {
      this.els.btnCloseSkill.addEventListener('click', () => this.close());
    }
    if (this.els.mapOverlay) {
      this.els.mapOverlay.addEventListener('click', (e) => {
        if (e.target === this.els.mapOverlay) this.close();
      });
    }
    if (this.els.skillOverlay) {
      this.els.skillOverlay.addEventListener('click', (e) => {
        if (e.target === this.els.skillOverlay) this.close();
      });
    }

    this.syncSoloCards();
    this.syncLanCards(this.lanMapId, this.lanSkillId);
  },

  isOpen() {
    return this.openKind !== null;
  },

  close() {
    this.openKind = null;
    if (this.els.mapOverlay) this.els.mapOverlay.classList.add('hidden');
    if (this.els.skillOverlay) this.els.skillOverlay.classList.add('hidden');
  },

  getActiveMapId(scope = this.scope) {
    return scope === 'lan' ? this.lanMapId : game.mapId;
  },

  getActiveSkillId(scope = this.scope) {
    return scope === 'lan' ? this.lanSkillId : game.selectedSkill;
  },

  _applyMapCardUI(prefix, mapId) {
    const cfg = getMapCfg(mapId);
    const vis = getMapVisual(cfg.id, cfg);
    const card = this.els[`${prefix}MapCard`];
    const icon = this.els[`${prefix}MapIcon`];
    const tag = this.els[`${prefix}MapTag`];
    const name = this.els[`${prefix}MapName`];
    const desc = this.els[`${prefix}MapDesc`];
    if (card) card.style.setProperty('--card-accent', vis.accent);
    if (icon) icon.innerHTML = vis.svg;
    if (tag) tag.textContent = cfg.tag || (cfg.shape === 'square' ? '方形擂台' : '圆形擂台');
    if (name) name.textContent = cfg.name;
    if (desc) desc.textContent = cfg.desc || '';
  },

  _applySkillCardUI(prefix, skillId) {
    const cfg = SKILLS[skillId] || SKILLS.poison_dart;
    const card = this.els[`${prefix}SkillCard`];
    const icon = this.els[`${prefix}SkillIcon`];
    const tag = this.els[`${prefix}SkillTag`];
    const name = this.els[`${prefix}SkillName`];
    const desc = this.els[`${prefix}SkillDesc`];
    if (card) card.style.setProperty('--card-accent', cfg.accent || '#c08cff');
    if (icon) icon.innerHTML = getSkillSvg(cfg.id);
    if (tag) tag.textContent = cfg.tag || '';
    if (name) name.textContent = cfg.name;
    if (desc) desc.textContent = cfg.desc || '';
  },

  syncSoloCards() {
    this._applyMapCardUI('solo', game.mapId);
    this._applySkillCardUI('solo', game.selectedSkill);
    if (this.openKind === 'map' && this.scope === 'solo') this.renderMapPicker();
    if (this.openKind === 'skill' && this.scope === 'solo') this.renderSkillPicker();
  },

  syncLanCards(mapId, skillId) {
    if (mapId && MAPS[mapId]) this.lanMapId = mapId;
    if (skillId && SKILLS[skillId]) this.lanSkillId = skillId;
    this._applyMapCardUI('lan', this.lanMapId);
    this._applySkillCardUI('lan', this.lanSkillId);
    if (this.openKind === 'map' && this.scope === 'lan') this.renderMapPicker();
    if (this.openKind === 'skill' && this.scope === 'lan') this.renderSkillPicker();
  },

  openMapPicker(scope = 'solo') {
    this.scope = scope;
    this.openKind = 'map';
    this.mapFilter = 'all';
    if (this.els.skillOverlay) this.els.skillOverlay.classList.add('hidden');
    this.renderMapPicker();
    if (this.els.mapOverlay) this.els.mapOverlay.classList.remove('hidden');
  },

  openSkillPicker(scope = 'solo') {
    this.scope = scope;
    this.openKind = 'skill';
    this.skillFilter = 'all';
    if (this.els.mapOverlay) this.els.mapOverlay.classList.add('hidden');
    this.renderSkillPicker();
    if (this.els.skillOverlay) this.els.skillOverlay.classList.remove('hidden');
  },

  renderMapPicker() {
    const activeId = this.getActiveMapId(this.scope);
    const activeCfg = getMapCfg(activeId);
    const allMaps = MAP_LIST.map(id => MAPS[id]).filter(Boolean);
    const circleCount = allMaps.filter(m => m.shape !== 'square').length;
    const squareCount = allMaps.filter(m => m.shape === 'square').length;

    if (this.els.mapSub) {
      const scopeTxt = this.scope === 'lan' ? '局域网房间共用地图' : '实时 3D 背景预览';
      this.els.mapSub.textContent = `已收录 ${allMaps.length} 张 3D 演武地图 · ${scopeTxt} · 点击即选并返回`;
    }
    if (this.els.mapCurrent) {
      this.els.mapCurrent.textContent = `当前：${activeCfg.name}`;
    }

    if (this.els.mapFilters) {
      const filters = [
        { id: 'all', label: `全部地图 (${allMaps.length})` },
        { id: 'circle', label: `圆形擂台 (${circleCount})` },
        { id: 'square', label: `方形擂台 (${squareCount})` }
      ];
      this.els.mapFilters.innerHTML = '';
      for (const fl of filters) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'picker-filter-btn' + (this.mapFilter === fl.id ? ' active' : '');
        btn.textContent = fl.label;
        btn.addEventListener('click', () => {
          this.mapFilter = fl.id;
          this.renderMapPicker();
        });
        this.els.mapFilters.appendChild(btn);
      }
    }

    if (this.els.mapGrid) {
      const list = allMaps.filter(m => {
        if (this.mapFilter === 'circle') return m.shape !== 'square';
        if (this.mapFilter === 'square') return m.shape === 'square';
        return true;
      });
      this.els.mapGrid.innerHTML = '';
      for (const m of list) {
        const isActive = (m.id === activeId);
        const vis = getMapVisual(m.id, m);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'picker-card map-item' + (isActive ? ' active' : '');
        card.dataset.map = m.id;
        card.style.setProperty('--item-accent', vis.accent);

        const banner = document.createElement('div');
        banner.className = 'picker-card-banner';
        banner.style.setProperty('--map-bg', vis.banner);

        const emblem = document.createElement('div');
        emblem.className = 'picker-card-emblem';
        emblem.innerHTML = vis.svg;

        const badges = document.createElement('div');
        badges.className = 'picker-card-badges';
        const shapePill = document.createElement('span');
        shapePill.className = 'picker-shape-pill';
        shapePill.textContent = m.shape === 'square' ? '方形擂台' : '圆形擂台';
        badges.appendChild(shapePill);
        if (isActive) {
          const sel = document.createElement('span');
          sel.className = 'picker-selected-badge';
          sel.textContent = '✓ 当前已选';
          badges.appendChild(sel);
        }
        banner.appendChild(emblem);
        banner.appendChild(badges);

        const titleRow = document.createElement('div');
        titleRow.className = 'picker-card-title-row';
        const nm = document.createElement('div');
        nm.className = 'picker-card-name';
        nm.textContent = m.name;
        titleRow.appendChild(nm);

        const tag = document.createElement('div');
        tag.className = 'picker-card-tag';
        tag.textContent = m.tag || '';

        const desc = document.createElement('div');
        desc.className = 'picker-card-desc';
        desc.textContent = m.desc || '';

        card.appendChild(banner);
        card.appendChild(titleRow);
        card.appendChild(tag);
        card.appendChild(desc);
        card.addEventListener('click', () => this.selectMap(m.id));
        this.els.mapGrid.appendChild(card);
      }
    }
  },

  renderSkillPicker() {
    const activeId = this.getActiveSkillId(this.scope);
    const activeCfg = SKILLS[activeId] || SKILLS.poison_dart;
    const allSkills = SKILL_LIST.map(id => SKILLS[id]).filter(Boolean);
    const cdCount = allSkills.filter(s => !(s.maxUses > 0)).length;
    const limitedCount = allSkills.filter(s => s.maxUses > 0).length;

    if (this.els.skillSub) {
      const scopeTxt = this.scope === 'lan' ? '局域网本局个人秘技' : '单机/试炼个人秘技';
      this.els.skillSub.textContent = `已收录 ${allSkills.length} 门 E 键秘技 · ${scopeTxt} · 点击即选并返回`;
    }
    if (this.els.skillCurrent) {
      this.els.skillCurrent.textContent = `当前：${activeCfg.name}`;
    }

    if (this.els.skillFilters) {
      const filters = [
        { id: 'all', label: `全部秘技 (${allSkills.length})` },
        { id: 'cd', label: `冷却秘技 (${cdCount})` },
        { id: 'limited', label: `限次秘技 (${limitedCount})` }
      ];
      this.els.skillFilters.innerHTML = '';
      for (const fl of filters) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'picker-filter-btn' + (this.skillFilter === fl.id ? ' active' : '');
        btn.textContent = fl.label;
        btn.addEventListener('click', () => {
          this.skillFilter = fl.id;
          this.renderSkillPicker();
        });
        this.els.skillFilters.appendChild(btn);
      }
    }

    if (this.els.skillGrid) {
      const list = allSkills.filter(s => {
        if (this.skillFilter === 'cd') return !(s.maxUses > 0);
        if (this.skillFilter === 'limited') return s.maxUses > 0;
        return true;
      });
      this.els.skillGrid.innerHTML = '';
      for (const s of list) {
        const isActive = (s.id === activeId);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'picker-card skill-item' + (isActive ? ' active' : '');
        card.dataset.skill = s.id;
        card.style.setProperty('--item-accent', s.accent || '#c08cff');

        const top = document.createElement('div');
        top.className = 'picker-card-top';

        const iconBox = document.createElement('div');
        iconBox.className = 'picker-skill-icon';
        iconBox.innerHTML = getSkillSvg(s.id);

        const meta = document.createElement('div');
        meta.className = 'picker-card-meta';

        const titleRow = document.createElement('div');
        titleRow.className = 'picker-card-title-row';
        const nm = document.createElement('div');
        nm.className = 'picker-card-name';
        nm.textContent = s.name;
        titleRow.appendChild(nm);

        if (isActive) {
          const sel = document.createElement('span');
          sel.className = 'picker-selected-badge';
          sel.textContent = '✓ 当前已选';
          titleRow.appendChild(sel);
        }

        const tag = document.createElement('div');
        tag.className = 'picker-card-tag';
        tag.textContent = `${s.tag || ''}${s.maxUses > 0 ? ' · 消耗品秘技' : ' · 冷却循环秘技'}`;

        meta.appendChild(titleRow);
        meta.appendChild(tag);
        top.appendChild(iconBox);
        top.appendChild(meta);

        const desc = document.createElement('div');
        desc.className = 'picker-card-desc';
        desc.textContent = s.desc || '';

        card.appendChild(top);
        card.appendChild(desc);
        card.addEventListener('click', () => this.selectSkill(s.id));
        this.els.skillGrid.appendChild(card);
      }
    }
  },

  selectMap(mapId) {
    if (!MAPS[mapId]) return;
    if (this.scope === 'lan') {
      this.lanMapId = mapId;
      this.syncLanCards(mapId, null);
      if (typeof net !== 'undefined') net.send({ type: 'set_map', mapId });
    } else {
      game.mapId = mapId;
      initAmbientParticles(mapId);
      this.syncSoloCards();
    }
    this.close();
  },

  selectSkill(skillId) {
    if (!SKILLS[skillId]) return;
    if (this.scope === 'lan') {
      this.lanSkillId = skillId;
      this.syncLanCards(null, skillId);
      if (typeof net !== 'undefined') net.send({ type: 'set_skill', skillId });
    } else {
      game.selectedSkill = skillId;
      player.setSkill(skillId);
      this.syncSoloCards();
    }
    this.close();
  }
};

loadoutPicker.init();
