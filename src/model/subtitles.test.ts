import { it,expect } from 'vitest'
import { webVtt } from './subtitles'

it('converts SRT timestamps while preserving caption text and line breaks',()=>{
  expect(webVtt('\uFEFF1\r\n00:00:02,800 --> 00:01:00,090\r\nHallo,\r\nWelt!')).toBe('WEBVTT\n\n1\n00:00:02.800 --> 00:01:00.090\nHallo,\nWelt!\n')
})
it('passes through VTT with cue settings and rejects text without caption timing',()=>{
  const text = 'WEBVTT\n\n00:01.100 --> 00:02.040 align:start\nHallo\n'
  expect(webVtt(text)).toBe(text)
  expect(()=>webVtt('Hallo')).toThrow()
})
