'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {checkSpace} = require('../tools/one-click.cjs')
const GiB = 1024 ** 3
const base = ['base','monitor']

test('a full download cache still requires room for the expanded guest', () => {
  const out = []
  const log = s => out.push(s)
  assert.throws(() => checkSpace(base,GiB,0,true,log), /下载后预计不足 2 GiB/)
  assert.throws(() => checkSpace(['ai'],7*GiB,3.5*GiB,true,log), /不足 4 GiB.*--base/)
  assert.throws(() => checkSpace([...base,'ai'],9*GiB,4*GiB,true,log), /不足 6 GiB/)
  assert.match(out[0], /8 GiB/)
  assert.match(out[1], /24 GiB/)
  assert.match(out[2], /32 GiB/)
})

test('resuming, reusing and staging an existing VHDX do not double count Linux contents', () => {
  const out = []
  const log = s => out.push(s)
  checkSpace(['monitor'],GiB,0,false,log)
  checkSpace(['ai'],GiB,0,false,log)
  assert.equal(out.length,2)
  assert.throws(() => checkSpace(['ai'],GiB,GiB,false,log), /下载缓存/)
  checkSpace([...base,'ai'],32*GiB,4*GiB,true,log)
  assert.equal(out.length,2)
})
