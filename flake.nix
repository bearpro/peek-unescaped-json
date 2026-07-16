{
  description = "Development environment for Peek unescaped JSON";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs {
        inherit system;
        config.allowUnfree = true;
      };
    in
    {
      devShells.${system}.default = pkgs.mkShell {
        packages = with pkgs; [
          nodejs_22
          git
          vscode
          xvfb-run
        ];

        shellHook = ''
          export VSCODE_TEST_EXECUTABLE="${pkgs.vscode}/bin/code"
          echo "Node: $(node --version)"
          echo "npm:  $(npm --version)"
        '';
      };
    };
}
