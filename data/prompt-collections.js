'use strict';

/**
 * Closed-set "collection" prompts. Every answer is a real, recognizable entry
 * in the set. Answer syntax: "Name | alias one; alias two"
 */
module.exports = [
  {
    id: 'blox-fruits',
    category: 'BLOX FRUITS',
    text: 'Name a fruit in Blox Fruits.',
    tiers: {
      10: ['Rocket', 'Spin'],
      15: ['Chop', 'Spring', 'Bomb', 'Smoke', 'Spike'],
      30: ['Flame', 'Falcon', 'Ice', 'Sand', 'Dark', 'Diamond', 'Light', 'Rubber', 'Barrier'],
      60: ['Ghost', 'Magma', 'Quake', 'Buddha', 'Love', 'Spider', 'Sound', 'Phoenix', 'Portal', 'Rumble', 'Pain'],
      85: ['Blizzard', 'Gravity', 'Mammoth', 'T-Rex | Trex; T Rex', 'Dough', 'Shadow', 'Venom', 'Control', 'Spirit', 'Gas'],
      100: ['Dragon', 'Leopard', 'Kitsune', 'Yeti'],
    },
  },
  {
    id: 'adopt-me-pets',
    category: 'ADOPT ME',
    text: 'Name a pet in Adopt Me.',
    tiers: {
      10: ['Dog', 'Cat', 'Rabbit', 'Chicken', 'Cow', 'Pig'],
      15: ['Pony', 'Red Panda', 'Robin', 'Otter', 'Buffalo', 'Husky', 'Beaver', 'Snow Puma', 'Fennec Fox', 'Dingo', 'Chocolate Labrador'],
      30: ['Bandicoot', 'Triceratops', 'Ground Sloth', 'Tasmanian Tiger', 'Unicorn', 'Dragon', 'Griffin', 'Cerberus', 'Guardian Lion', 'Metal Ox', 'Golden Dragon', 'Robo Dog', 'T-Rex | Trex; T Rex', 'Dodo', 'Snow Owl'],
      60: ['Turtle', 'Kangaroo', 'Frost Fury', 'Queen Bee', 'King Bee', 'Monkey King', 'Albino Monkey', 'Skele-Rex | Skelerex; Skele Rex'],
      85: ['Owl', 'Parrot', 'Crow', 'Evil Unicorn | Evil Uni', 'Arctic Reindeer', 'Giraffe'],
      100: ['Bat Dragon', 'Shadow Dragon', 'Frost Dragon', 'Kitsune'],
    },
  },
  {
    id: 'luau',
    category: 'SCRIPTING',
    text: 'Name a Luau keyword, type, or built-in global.',
    tiers: {
      10: ['function', 'local', 'if', 'end', 'true', 'false', 'nil', 'print'],
      15: ['then', 'else', 'elseif', 'for', 'while', 'do', 'return', 'and', 'or', 'not'],
      30: ['string', 'number', 'boolean', 'table', 'repeat', 'until', 'break', 'in', 'continue', 'type', 'typeof', 'tostring', 'tonumber', 'pairs', 'ipairs', 'warn', 'error', 'pcall', 'wait', 'math', 'task', 'select', 'next', 'self'],
      60: ['spawn', 'delay', 'tick', 'time', 'require', 'assert', 'xpcall', 'setmetatable', 'getmetatable', 'rawget', 'rawset', 'unpack', 'coroutine', 'os', 'debug', 'utf8', 'bit32', 'Random', 'DateTime', 'Instance', 'Vector3', 'Vector2', 'CFrame', 'UDim', 'UDim2', 'Color3', 'BrickColor', 'TweenInfo', 'Enum', 'Ray', 'Region3'],
      85: ['any', 'unknown', 'never', 'shared', 'script', 'workspace', 'game', 'plugin', 'userdata', 'thread', 'buffer', 'vector', 'NumberRange', 'NumberSequence', 'ColorSequence', 'rawequal', 'rawlen'],
      100: ['newproxy', 'collectgarbage', 'gcinfo', 'export', 'getfenv', 'setfenv', 'stats', 'version', 'printidentity', 'PluginManager', 'UserSettings'],
    },
  },
  {
    id: 'avatar-items',
    category: 'AVATAR',
    text: 'Name a type of Roblox avatar item.',
    tiers: {
      10: ['Hat', 'Hair', 'Face', 'Shirt', 'Pants'],
      15: ['T-Shirt', 'Jacket', 'Glasses', 'Dress', 'Sweater'],
      30: ['Skirt', 'Shorts', 'Backpack', 'Wings', 'Gear', 'Face Accessory'],
      60: ['Neck Accessory', 'Shoulder Accessory', 'Back Accessory', 'Waist Accessory', 'Front Accessory', 'Bundle', 'Emote', 'Animation', 'Layered Clothing'],
      85: ['Head', 'Body Part', 'Package', 'Classic Clothing', 'Limited'],
      100: ['Limited U | Limited Unique', 'UGC | User Generated Content', 'Dynamic Head', 'Outfit'],
    },
  },
  {
    id: 'genres',
    category: 'GENRE',
    text: 'Name a type of Roblox game genre.',
    tiers: {
      10: ['Obby', 'Tycoon', 'Simulator', 'Roleplay'],
      15: ['Horror', 'Fighting', 'Shooter', 'Parkour'],
      30: ['RPG', 'Survival', 'Hangout', 'Tower Defense', 'Battlegrounds', 'Racing', 'Sports', 'Clicker', 'PvP', 'Sandbox', 'Adventure'],
      60: ['Idle', 'Strategy', 'Puzzle', 'Board Game', 'Battle Royale', 'Open World', 'Farming', 'Party', 'Music', 'Platformer', 'Trading', 'PvE', 'Action', 'Simulation'],
      85: ['Trivia', 'Quiz', 'RNG', 'Incremental', 'Roguelike', 'Visual Novel', 'MMORPG', 'Card Game', 'Stealth', 'Driving', 'Mining', 'Fishing', 'Rhythm', 'Story', 'Comedy', 'Exploration', 'Social Deduction', 'Dungeon Crawler'],
      100: ['Extraction', 'Auto Battler', 'Hero Shooter'],
    },
  },
  {
    id: 'studio-services',
    category: 'STUDIO',
    text: 'Name a service in Roblox Studio.',
    tiers: {
      10: ['Workspace', 'Players', 'Lighting'],
      15: ['ReplicatedStorage', 'ServerStorage', 'ServerScriptService', 'StarterGui'],
      30: ['StarterPack', 'StarterPlayer', 'ReplicatedFirst', 'SoundService', 'TweenService', 'RunService', 'Debris'],
      60: ['HttpService', 'DataStoreService', 'MarketplaceService', 'TeleportService', 'CollectionService', 'PathfindingService', 'PhysicsService', 'UserInputService', 'ContextActionService', 'TextService', 'ChatService', 'Teams', 'BadgeService', 'InsertService', 'ContentProvider', 'GuiService'],
      85: ['MemoryStoreService', 'MessagingService', 'GroupService', 'PolicyService', 'SocialService', 'LocalizationService', 'HapticService', 'VRService', 'AnalyticsService', 'AssetService'],
      100: ['ChangeHistoryService', 'ScriptContext', 'LogService', 'Selection', 'GeometryService', 'MaterialService', 'AudioService'],
    },
  },
];
