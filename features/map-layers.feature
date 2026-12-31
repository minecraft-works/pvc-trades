Feature: Map layers
  As a player looking at my search on the map
  I want to choose what the map shows: players, player shops, admin shops, collectables and map art
  So that I see the shops, or where the server's own items and pictures are, without the rest in the way

  # The Map view's Layers menu (ADR-058 §2a): each layer on or off apart; a
  # gallery's layer (Collectables, Art) shows its items in the search's shops,
  # where players placed them, or both, drawn as themselves. The galleries'
  # own filter is theirs alone: it leaves the map as it is.

  @map @layers @players
  Scenario: Players and shops are layers of their own
    Given the app is loaded with mock shop data
    And there is a player "Alice" in the overworld at (50, 50)
    When I search for "diamond" in the want field
    And I open the results map with the players online
    Then the results map shows 2 shop dots
    And the player "Alice" is on the map
    When I press Tab on the map
    Then the Layers button has the focus
    When I turn the "Players" layer off
    Then no player is on the map
    And the results map shows 2 shop dots
    When I turn the "Player shops" layer off
    Then the results map shows 0 shop dots
    When I turn the "Admin shops" layer off
    Then the results map shows 0 shop dots

  @map @layers @admin @keyboard
  Scenario: Player shops and admin shops are layers of their own, the admin shops black
    Given the app is loaded with player and admin shops
    When I choose the "Map" tab
    Then the map draws 2 player shops and 2 admin shops
    And the player shops' dots are white and the admin shops' black
    And the map hides the floating dot legend
    And the Layers menu shows the dot colours next to "Player shops" and "Admin shops"
    When I turn the "Admin shops" layer off
    Then the map draws 2 player shops and 0 admin shops
    When I turn the "Player shops" layer off
    Then the map draws 0 player shops and 0 admin shops
    When I press Space on the "Admin shops" layer's switch
    Then the map draws 0 player shops and 2 admin shops

  @map @layers @admin @touch
  Scenario: On a phone the admin shops' layer is a tap away
    Given the screen is a phone's, 390 pixels wide
    And the app is loaded with player and admin shops
    When I tap the "Map" tab
    And I tap the "Admin shops" layer
    Then the map draws 2 player shops and 0 admin shops
    And the Layers menu's button and choices are at least 44 pixels tall

  @map @layers @players
  Scenario: Choosing layers changes only what the map shows: it stays where it looks, and Show all fits it to them
    Given the app is loaded with mock shop data
    And there is a player "Alice" in the overworld at (50, 50)
    When I search for "diamond" in the want field
    And I open the results map with the players online
    And I zoom the Map view in and move it
    And I mark the Map view's map and its tiles
    And I turn the "Players" layer off
    And I turn the "Player shops" layer off
    Then the results map shows 0 shop dots
    When I turn the "Players" layer on
    And I turn the "Player shops" layer on
    And there should be an edge marker pointing toward "Alice"
    And the Map view's map is the one I marked, its tiles in place
    And the Map view looks where I left it
    When I show all on the map
    Then the results map shows 2 shop dots
    And the Map view no longer looks where I left it
    And the Layers menu is closed, its button focused

  @map @layers @collectables
  Scenario: The Collectables layer draws the items in shops, placed, or both, and a pressed one shows in its view
    Given shops trade "Nerchius Poop", a "Revenge" helmet and the "Playtime Certificate", and plain diamonds
    And the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I choose the "Map" tab
    And I show the "Collectables" layer on the map as "Placed"
    When I show all on the map
    Then the map draws "Nerchius Poop" at 1 places
    And the map draws "Nerchius Poop" as the game draws it
    When I mark the drawn "Nerchius Poop" on the map
    And I turn the "Players" layer off
    Then the map still shows the drawn "Nerchius Poop" I marked, not drawn again
    When I show the "Collectables" layer on the map as "All"
    Then the map draws "Nerchius Poop" at 2 places
    When I click the placed "Nerchius Poop" on the map
    Then the Collectables view shows "Nerchius Poop" in front of me, its place button focused
    And the collectables' filter is on "All"
    When I go back in the browser
    Then the map draws "Nerchius Poop" at 2 places
    When I turn the "Collectables" layer off
    Then the map shows no collectables or pictures

  @map @layers @collectables
  Scenario: The galleries' own filter leaves the map as it is
    Given shops trade "Nerchius Poop", a "Revenge" helmet and the "Playtime Certificate", and plain diamonds
    And the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I open the Collectables view
    And I show only the collectables placed in the world
    And I choose the "Map" tab
    Then the map shows no collectables or pictures

  @map @layers @map-art
  Scenario: The Art layer draws a picture at the shop that sells it and where it hangs
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"
    And players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I choose the "Map" tab
    And I show the "Art" layer on the map as "In shops"
    When I show all on the map
    Then the map draws the picture "Sunset"
    When I show the "Art" layer on the map as "Placed"
    When I show all on the map
    Then the map draws the picture "Chess"
    When I click the placed "Chess" on the map
    Then the selected item's tooltip should stay visible on the map
    When I right-click the placed "Chess" on the map
    Then the context menu should show a preview of the art "Chess"
    When I choose "Open" from the map context menu
    Then the viewer shows "Chess"
    When I go back in the browser
    Then the Map view shows the results map in the page, under the search
    And the viewer is closed

  @map @layers @collectables
  Scenario: With a gallery's layer on, the Map view stays where I moved it while the layer loads, and comes back there
    Given shops trade "Nerchius Poop", a "Revenge" helmet and the "Playtime Certificate", and plain diamonds
    And the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I choose the "Map" tab
    And I show the "Collectables" layer on the map as "All"
    And I zoom the Map view in and move it
    And I choose the "Collectables" tab
    And I choose the "Map" tab
    Then the Map view looks where I left it
    When I zoom the Map view in and move it
    And I go back in the browser
    And I go forward in the browser
    Then the Map view looks where I left it

  @map @layers @map-art @keyboard
  Scenario: Escape closes a picture opened on the map, back on the Map view; Forward opens it again
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"
    And players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I choose the "Map" tab
    And I show the "Art" layer on the map as "Placed"
    When I show all on the map
    And I click the placed "Chess" on the map
    And I right-click the placed "Chess" on the map
    And I choose "Open" from the map context menu
    Then the viewer shows "Chess"
    When I press Escape in the viewer
    Then the viewer is closed
    And the Map view still shows
    And the selected item's tooltip should stay visible on the map
    And the selected shop circle should be hidden
    When I go forward in the browser
    Then the viewer shows "Chess"
    When I click the viewer's "Close" button
    Then the viewer is closed
    And the Map view still shows
    And the selected item's tooltip should stay visible on the map
    And the selected shop circle should be hidden
    When I go back in the browser
    Then the selected item's tooltip should be hidden
    When I go forward in the browser
    Then the selected item's tooltip should stay visible on the map
    And the selected shop circle should be hidden

  @map @layers @map-art @error
  Scenario: A layer whose items can't be had says so, and the map shows the rest
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"
    And the history Worker cannot serve the map art
    And the app is open
    When I choose the "Map" tab
    And I show the "Art" layer on the map as "All"
    Then I should see the message "Couldn't load the Art layer. Check your connection and try again."
    And the map shows no collectables or pictures
    And the Map view still shows

  @map @layers @collectables @keyboard
  Scenario: The keyboard opens the Layers menu, chooses a layer, and Escape closes the menu, not the view
    Given shops trade "Nerchius Poop", a "Revenge" helmet and the "Playtime Certificate", and plain diamonds
    And the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the app is open
    When I choose the "Map" tab
    And I open the map's Layers menu with the keyboard
    And I press Space on the "Collectables" layer's switch
    And I press "ArrowLeft" on the choice of the "Collectables" layer
    Then the "Collectables" layer shows "Placed" on the map
    When I press "Escape"
    Then the Layers menu is closed, its button focused
    And the Map view still shows

  @map @layers @collectables @touch
  Scenario: On a phone the Layers menu is large enough to tap, and a tap on an item shows it in its view
    Given shops trade "Nerchius Poop", a "Revenge" helmet and the "Playtime Certificate", and plain diamonds
    And the game's textures can be read
    And players' game mods saw "Nerchius Poop" in an item frame and a "Golden Poop" no shop trades
    And the screen is a phone's, 390 pixels wide
    And the app is open
    When I tap the "Map" tab
    And I tap "Placed" of the "Collectables" layer on the map
    Then the Layers menu's button and choices are at least 44 pixels tall
    When I tap Show all in the Layers menu
    And I tap the placed "Nerchius Poop" on the map
    Then the Collectables view shows "Nerchius Poop" in front of me, its place button focused
    And the collectables' filter is on "Placed"

  @map @layers @map-art
  Scenario: Map art thumbnails on the map use bounded thumbnail canvases
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"
    And players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I choose the "Map" tab
    And I show the "Art" layer on the map as "Placed"
    And I show all on the map
    Then the map draws the picture "Chess"
    And every placed map art canvas on the map is at most 64 pixels wide and tall
