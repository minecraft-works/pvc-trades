Feature: Map art icons on the trade rows
  As a player searching the trades
  I want to see at a glance which map art I can look at
  So that I open a map's or bundle's picture straight from its row

  A row's picture icon opens the pictures players sent from the game; it is
  greyed for map art nobody sent yet (ADR-049, section 13 for bundles).

  Background:
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"

  @map-art
  Scenario: A bundle only takes the pictures of its name that hang near its shop
    Given a player sent "Sunset" and players saw "Garden" side by side on a wall 40 blocks from the shop
    And the app is open
    Then the row of "Garden" has no picture icon
    And the row of "Unsent" has a greyed picture icon

  @map-art
  Scenario: A bundle by name opens the larger picture as it hangs
    Given players saw "Garden" side by side on a wall next to the shop
    And the app is open
    When I open the picture of "Garden" from its row
    Then the viewer shows "Garden"
    And the viewer offers no previous or next picture

  @map-art @back
  Scenario: Back closes a row's picture and the trades stay; Forward and a reload open it again
    Given players saw "Garden" side by side on a wall next to the shop
    And the app is open
    When I open the picture of "Garden" from its row
    And I go back in the browser
    Then the viewer is closed
    And the trades show in the table
    When I go forward in the browser
    Then the viewer shows "Garden"
    When I reload the page
    Then the viewer shows "Garden"
    When I press Escape in the viewer
    Then the viewer is closed
    And the trades show in the table

  @map-art @error
  Scenario: Without the map art index no row has an icon, and the page says why
    Given the history Worker cannot serve the map art
    And the app is open
    Then no row has a picture icon
    When I open the Map Art page
    Then the Map Art page says "Couldn't load the map art. Check your connection and try again."

  @map-art @error
  Scenario: A Map Art page that couldn't load its pictures loads them with Try again
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the history Worker cannot serve the map art index until the connection is back
    And the app is open
    When I open the Map Art page
    Then the Map Art page says "Couldn't load the map art. Check your connection and try again."
    When the connection is back
    And I press Try again on the Map Art page
    Then the page draws its pictures
    When I choose the "Trades" tab
    Then the row of "Sunset" has a picture icon

  @map-art @error
  Scenario: A picture the history Worker lost is marked in the viewer
    Given a player sent the picture of "Sunset", but the history Worker lost it
    And the app is open
    When I open the picture of "Sunset" from its row
    Then the viewer shows "Sunset"
    And the viewer says its picture could not be loaded

  @map-art @error
  Scenario: Map art code that fails to load is told from the row, and opens on the next try
    Given a player sent the picture of "Sunset" from the game
    And the code of "the Map Art page" fails to load
    And the app is open
    When I try to open the picture of "Sunset" from its row
    Then I should see the message "Couldn't load the map art. Check your connection and try again."
    When the connection is back
    And I open the picture of "Sunset" from its row
    Then the viewer shows "Sunset"

  @map-art @error @back
  Scenario: A row's picture whose code fails to load leaves no history entry behind
    Given a player sent the picture of "Sunset" from the game
    And the code of "the Map Art page" fails to load
    And the app is open
    When I try to open the picture of "Sunset" from its row
    Then I should see the message "Couldn't load the map art. Check your connection and try again."
    And the step that failed left no history entry: Back leaves the app

  @map-art @error
  Scenario: A Map Art page that fails to load is told, and opens on the next try
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the code of "the Map Art page" fails to load
    And the app is open
    When I try to open the Map Art page
    Then I should see the message "Couldn't load the map art. Check your connection and try again."
    And the trades still show
    When the connection is back
    And I open the Map Art page
    Then the page lists "Chess" then "Sunset"

  @map-art @touch
  Scenario: On a touch screen a tap on the icon opens the picture
    Given a player sent the picture of "Sunset" from the game
    And the app is open
    When I tap the picture icon of "Sunset"
    Then the viewer shows "Sunset"
    And the picture is drawn in the game's colours

  @map-art @keyboard
  Scenario: The picture icon opens from the keyboard, and the focus comes back to it
    Given a player sent the picture of "Sunset" from the game
    And the app is open
    When I tab from the row of "Sunset" to its picture icon
    And I press "Enter"
    Then the viewer shows "Sunset"
    When I press Escape in the viewer
    Then the picture icon of "Sunset" has the focus

  @map-art @keyboard
  Scenario: A greyed icon says nobody sent the picture, and Tab passes it by
    Given a player sent the picture of "Sunset" from the game
    And the app is open
    Then the picture icon of "Sunset" is named "Map art picture"
    And the row of "Unsent" has a greyed picture icon
    And the picture icon of "Unsent" is named "Map art: nobody sent its picture yet"
    And Tab goes through the row of "Unsent" without stopping on its picture icon