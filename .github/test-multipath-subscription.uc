/* A subscription update that drops the main node switches to a node of a
 * subscription, not to the first node of the configuration: on a fresh
 * install that is the direct leg of the multipath example. Run as:
 * podman run --rm -v $PWD:/src:Z docker.io/openwrt/rootfs:x86_64 ucode /src/.github/test-multipath-subscription.uc */
import { readfile, writefile, mkdir, popen } from 'fs';
import { cursor } from 'uci';
system('mkdir -p /usr/share/ucode /var/run/ubus /var/run/homeproxy && cp -r /src/.github/ucode-stubs/. /usr/share/ucode/');
system('(/sbin/ubusd &); sleep 1');
function md5(str) {
	writefile('/tmp/.md5-input', str);
	const p = popen('md5sum /tmp/.md5-input');
	const out = p.read('all');
	p.close();
	return substr(out, 0, 32);
}
writefile('/etc/config/homeproxy', readfile('/src/root/etc/config/homeproxy'));
const c = cursor();
const url = 'http://subscription.invalid/nodes', label = 'hy2-old', name = md5(label);
c.set('homeproxy', 'subscription', 'subscription_url', [url]);
c.set('homeproxy', 'subscription', 'update_via_proxy', '1');
c.set('homeproxy', 'subscription', 'filter_nodes', 'disabled');
c.set('homeproxy', name, 'node');
const stored = { label, type: 'hysteria2', address: 'old.example.com', port: '443', password: 'pw', tls: '1', grouphash: md5(url) };
for (let option in stored) c.set('homeproxy', name, option, stored[option]);
c.set('homeproxy', 'config', 'main_node', name);
c.commit('homeproxy');
writefile('/tmp/subscription.b64', b64enc('hysteria2://pw@new.example.com:8443?sni=new.example.com#hy2-new'));
writefile('/usr/bin/wget', '#!/bin/sh\ncat /tmp/subscription.b64\n');
system('chmod 755 /usr/bin/wget');
writefile('/etc/init.d/homeproxy', '#!/bin/sh\necho "init $1" >> /tmp/init.log\n'); system('chmod 755 /etc/init.d/homeproxy');
system(`ucode -e "import { connect } from 'ubus'; import * as uloop from 'uloop'; uloop.init(); const c = connect(); c.publish('luci.homeproxy', { singbox_get_features: { call: () => ({ with_quic: true }) } }); uloop.run();" & sleep 1`);
const rc = system('ucode -L /src/root/etc/homeproxy/scripts /src/root/etc/homeproxy/scripts/update_subscriptions.uc');
const r = cursor();
const main = r.get('homeproxy', 'config', 'main_node');
if (rc !== 0 || main !== md5('hy2-new') || r.get('homeproxy', main, 'type') !== 'hysteria2') {
	print(readfile('/var/run/homeproxy/homeproxy.log'));
	die(sprintf('FAIL: main node after the update is %s (%s), rc %d\n', main, r.get('homeproxy', main, 'type'), rc));
}
print('PASS: a subscription update that drops the main node switches to a subscription node\n');
