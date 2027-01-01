# Licensing

Lazurio Bots is open source under the [Apache License 2.0](LICENSE), as is
OpenMausBot, which it is built from. Lazurio maintains this repository. The
authors of OpenMausBot hold the copyright in their work, and neither maintain
nor endorse this one.

Upstream's folder `enterprise/` is under a commercial license and is **not in
this repository**, neither in its tree nor in its history
([`UPSTREAM.md`](UPSTREAM.md)). Nothing here needs or takes a license key. The
next section is upstream's, about its own repository.

## Upstream's carve-out: `enterprise/`

Everything under `enterprise/` is source-available under the
[OpenMausBot Enterprise License](enterprise/LICENSE), not Apache 2.0. You may
read, build, and evaluate it, and run it freely in development and test.
Running its features in production needs a license key issued for your
organisation. Hosting it for third parties or white-labelling the product needs
a partner agreement. Buyers of the MausBot SDK plan accept one when they buy.

Delete the folder and what remains is the open-source edition: the server
reports `{"edition":"oss"}` and ordinary standalone operation is unchanged.
A workspace explicitly configured for hosted sign-in refuses remote access
without that optional adapter; removing the enterprise layer must not bypass
its configured sign-in authority. The `open-source edition builds without
enterprise/` CI job proves the OSS build, boot response and absent adapter
factory; it does not exercise every hosted HTTP route. The isolated hosted
workspace tests verify those sign-in and revocation paths separately. The list
of entitlement ids the server understands is in [`enterprise/FEATURES`](enterprise/FEATURES).

The routing rule for new work: could any open-source user want it? Then it goes
in core, as a public pull request. Organisation-, admin- or tier-flavoured?
Then it lives in `enterprise/` behind an entitlement. Customer-specific brand,
skills, packages or connectors belong in that customer's own repository as
data and configuration, never as a fork.

## Contributions

- Contribute under Apache 2.0. No DCO sign-off or CLA is required. Submit only
  code you wrote or have the right to contribute. [`CLA.md`](CLA.md) is
  upstream's, for its `enterprise/`, and asks nothing of you here.
- What is wrong in upstream's own code belongs to
  [OpenMausBot](https://github.com/milind-soni/OpenMausBot); it comes here with
  a release.
- Lazurio reviews every change ([`CODEOWNERS`](.github/CODEOWNERS)).

## Third-party components and trademarks

Bundled third-party software keeps its own licenses; notices, license texts,
source locations and the SBOM are listed in [NOTICE](NOTICE) and
[`third_party/`](third_party/). The OpenMausBot and MausBot names and the
mascot are trademarks of Supamaus Software Private Limited; the Apache License
does not grant trademark rights (section 6),
so a product built on OpenMausBot needs its own name unless a partner agreement
says otherwise.
