import { describe, expect, it } from 'vitest';
import { assessComponent } from '../../apps/cloudflare/src/config/components';

describe('local component configuration assessment; no provider calls', () => {
  it('blocks an enabled mandatory database and reports its missing name only', () => {
    expect(assessComponent('database',true,{})).toEqual({component:'database',status:'blocked',missing:['DB']});
  });
  it('leaves optional integrations not configured without affecting independent components', () => {
    expect(assessComponent('telegram',true,{})).toEqual({component:'telegram',status:'not_configured',missing:['TELEGRAM_BOT_TOKEN','TELEGRAM_CHANNEL_ID']});
    expect(assessComponent('database',true,{DB:{prepare(){}}}).status).toBe('configured');
    expect(assessComponent('x',false,{})).toEqual({component:'x',status:'not_configured',missing:[]});
  });
  it('does not describe present configuration as healthy or connected', () => {
    expect(assessComponent('ai',true,{AI_API_KEY:'synthetic-value'}).status).toBe('configured');
  });
  it.each(['','  ','changeme','<replace>','${SECRET}'])('rejects missing or placeholder value %#', value => {
    expect(assessComponent('news',true,{NEWS_API_KEY:value}).status).toBe('not_configured');
  });
  it('does not expose values in its output', () => {
    const result=assessComponent('telegram',true,{TELEGRAM_BOT_TOKEN:'private-fixture'});
    expect(JSON.stringify(result)).not.toContain('private-fixture');
    expect(result.missing).toEqual(['TELEGRAM_CHANNEL_ID']);
  });
  it('requires a database binding rather than a scalar pretending to be one', () => {
    expect(assessComponent('database',true,{DB:'fake'}).status).toBe('blocked');
  });
  it('blocks only enabled mandatory admin or queue capability when missing', () => {
    expect(assessComponent('admin',true,{})).toEqual({component:'admin',status:'blocked',missing:['ADMIN_API_TOKEN']});
    expect(assessComponent('queue',true,{})).toEqual({component:'queue',status:'blocked',missing:['JOBS_QUEUE']});
    expect(assessComponent('queue',true,{JOBS_QUEUE:{send(){}}}).status).toBe('configured');
    expect(assessComponent('admin',false,{}).status).toBe('not_configured');
  });

});
