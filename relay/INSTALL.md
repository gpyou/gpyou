# Install Go (Linux x86_64)

> Requires Go ≥ 1.22

```bash
# set a version you’re comfortable with (1.22.x or newer)
GO_VER=1.22.0

# download official tarball
wget https://go.dev/dl/go${GO_VER}.linux-amd64.tar.gz

# remove any old go and install to /usr/local
sudo rm -rf /usr/local/go
sudo tar -C /usr/local -xzf go${GO_VER}.linux-amd64.tar.gz

# add to PATH (bash)
echo 'export PATH=$PATH:/usr/local/go/bin' >> ~/.bashrc
echo 'export GOPATH=$HOME/go' >> ~/.bashrc
echo 'export PATH=$PATH:$GOPATH/bin' >> ~/.bashrc
source ~/.bashrc

# verify
go version
