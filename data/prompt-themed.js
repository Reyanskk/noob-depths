'use strict';

/**
 * Themed open-set prompts. Each has a curated list of valid answers with
 * rarity tiers. Answer syntax: "Name | alias one; alias two"
 */
module.exports = [
  {
    id: 'horror',
    category: 'HORROR',
    text: 'Name a Roblox horror game.',
    tiers: {
      10: ['DOORS', 'Piggy'],
      15: ['The Mimic', 'Evade', 'Forsaken'],
      30: ['Flee the Facility', 'Pressure', 'Apeirophobia', 'Grace', "Dandy's World"],
      60: ['Specter', 'Rooms', 'Survive the Killer', 'Before the Dawn', 'Guts & Blackpowder | G&B'],
      85: ['Flicker', 'Residence Massacre', 'Stop it Slender'],
    },
  },
  {
    id: 'simulator',
    category: 'SIMULATOR',
    text: 'Name a Roblox game with "Simulator" in its name.',
    tiers: {
      10: ['Pet Simulator 99 | Pet Sim 99', 'Bee Swarm Simulator'],
      15: ['Pet Simulator X | Pet Sim X'],
      30: ['Pet Simulator', 'Mining Simulator 2', 'Clicker Simulator', 'Sonic Speed Simulator', 'Anime Fighters Simulator', 'Power Simulator', 'Arm Wrestle Simulator'],
      60: ['Treasure Hunt Simulator', 'Firework Simulator', 'Mining Simulator', 'Dinosaur Simulator', 'Weight Lifting Simulator'],
    },
  },
  {
    id: 'classic',
    category: 'CLASSIC',
    text: 'Name a classic Roblox game from the 2010s.',
    tiers: {
      10: ['Work at a Pizza Place', 'Natural Disaster Survival', 'Jailbreak', 'Murder Mystery 2'],
      15: ['Prison Life', 'Flood Escape', 'Flood Escape 2', 'MeepCity', 'Theme Park Tycoon 2'],
      30: ['Epic Minigames', 'Booga Booga', 'Doomspire Brickbattle', 'Crossroads', 'Reason 2 Die', 'Apocalypse Rising', 'Paintball', 'Welcome to the Town of Robloxia', 'Sword Fights on the Heights IV | Sword Fights on the Heights; SFOTH', 'Sword Fighting Tournament', 'Stop it Slender', 'Before the Dawn', 'Speed Run 4', 'Lumber Tycoon 2'],
      60: ['Super Bomb Survival', 'Mad Paintball', 'The Normal Elevator', 'Dungeon Quest', 'Treasure Quest', 'Vampire Hunters 3', 'Survive the Disasters', 'Ultimate Driving', 'RoCitizens', 'Field Trip World', 'Innovation Inc. Security | Innovation Inc', 'The Plaza', 'Roblox High School'],
      85: ['Super Nostalgia Zone'],
      100: ['Unturned', 'Tiny Tanks', 'Super Blocky Ball', 'Generic Roleplay Gaem'],
    },
  },
  {
    id: 'anime',
    category: 'ANIME',
    text: 'Name a Roblox game based on an anime.',
    tiers: {
      10: ['The Strongest Battlegrounds | Strongest Battlegrounds', 'Blox Fruits'],
      15: ['Blue Lock Rivals'],
      30: ['Jujutsu Shenanigans', 'Jujutsu Infinite', 'Heroes Battlegrounds', 'Project Slayers', 'Grand Piece Online | GPO', 'King Legacy', 'Fruit Battlegrounds', 'A One Piece Game', 'Dragon Blox', 'Demonfall', 'Haikyuu Legends', 'Shindo Life'],
      60: ['Sakura Stand', 'Anime Vanguards', 'Anime Last Stand', 'Anime Adventures', 'All Star Tower Defense | ASTD', 'A Universal Time | AUT', 'Your Bizarre Adventure | YBA'],
      85: ['Anime Battle Arena | ABA', 'Pixel Piece', 'Peroxide', 'Dragon Ball Online Generations | DBOG', 'Anime Defenders'],
    },
  },
  {
    id: 'driving',
    category: 'DRIVING',
    text: 'Name a Roblox game about cars or driving.',
    tiers: {
      10: ['Car Crushers 2', 'Driving Empire'],
      15: ['Midnight Racing: Tokyo | Midnight Racing', 'Emergency Response: Liberty County | ERLC'],
      30: ['Greenville', 'Vehicle Legends', 'Emergency Hamburg', 'A Dusty Trip'],
      60: ['Car Dealership Tycoon', 'Southwest Florida', 'Driving Simulator'],
      85: ['Ultimate Driving: Westover Islands | Ultimate Driving; Westover Islands'],
    },
  },
];
